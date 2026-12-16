<?php
/**
 * Make the subscriptions table agree with Stripe, and say so when it did not.
 *
 *   /usr/local/bin/php /home/<cpanel-user>/public_html/api/cron_stripe_reconcile.php
 *
 * (CLI runs need no key; an HTTP call needs ?key=CRON_KEY. Add --dry-run on
 * the CLI, or &dry=1 over HTTP, to see what it WOULD change and write nothing.)
 *
 * WHY THIS EXISTS. Premium is decided entirely by the local subscriptions
 * table, and until now the only thing that wrote Stripe's half of it was the
 * webhook. Nothing ever asked Stripe what was true. So a webhook Stripe could
 * not deliver was not a delayed update, it was a permanent wrong answer:
 *
 *   invoice.paid missed      -> expires_at never extends, and a paying member
 *                               silently loses Premium at period end
 *   checkout.session missed  -> someone pays and never gets Premium at all
 *   subscription.deleted     -> a cancelled member keeps Premium forever
 *
 * On 2026-12-13 Stripe started failing to reach the webhook on the sandbox
 * account -- six attempts, all "other errors", meaning it never got an HTTP
 * response at all. The endpoint itself was fine (405 to a browser, and the
 * 5-minute healthcheck passed throughout) because that healthcheck runs on
 * this server, so it cannot see a problem that lives between Stripe and us.
 * That is the gap this file closes: it reads from Stripe's side.
 *
 * WHAT IT WILL NOT TOUCH, and this is the important part. The subscriptions
 * table is shared by four writers: this one, RevenueCat (App Store and Play),
 * admin_grant_premium.php ('gift:admin'), and golive_sandbox_premium.php
 * ('stripe:sandbox-gift' -- the people who paid while payments were in test
 * mode and were comped). A reconciler that turned off every row Stripe does
 * not know about would strip Premium from every one of them, including the
 * comped members, whose product_id starts with 'stripe:' and would fool any
 * prefix check.
 *
 * So the selector is stripe_subscription_id IS NOT NULL. That column is set
 * only by stripe_upsert_subscription(), i.e. only by a real Stripe
 * subscription; golive_sandbox_premium.php explicitly NULLs it, and gifts and
 * RevenueCat never set it. If the row did not come from Stripe, this file
 * does not have an opinion about it.
 */
require_once __DIR__ . '/../includes/helpers.php';
require_once __DIR__ . '/../includes/stripe.php';

$isCli = PHP_SAPI === 'cli';
if (!$isCli) {
    $key = (string)($_GET['key'] ?? '');
    if (!defined('CRON_KEY') || CRON_KEY === '' || !hash_equals(CRON_KEY, $key)) {
        error_response('Not authorized.', 401);
    }
}
$dry = $isCli
    ? in_array('--dry-run', $argv ?? [], true)
    : ((string)($_GET['dry'] ?? '') === '1');

$out = [];
$say = function (string $line) use (&$out, $isCli) { $out[] = $line; if ($isCli) echo $line . "\n"; };

if (!stripe_configured()) {
    $say('Stripe is not configured on this install — nothing to reconcile.');
    if (!$isCli) json_response(['ok' => true, 'configured' => false, 'log' => $out]);
    exit(0);
}

$pdo = db();
ensure_stripe_columns($pdo);

/* ---- 1. everything Stripe knows about ------------------------------- */
$stripeSubs = [];
$starting = null;
$pages = 0;
do {
    $q = ['status' => 'all', 'limit' => 100, 'expand' => ['data.items']];
    if ($starting) $q['starting_after'] = $starting;
    $res = stripe_request('GET', '/v1/subscriptions?' . http_build_query($q));
    if (isset($res['error'])) {
        // Could not read Stripe. Say so and change NOTHING: a half-read list
        // would look exactly like "these subscriptions were cancelled".
        $msg = 'Could not read subscriptions from Stripe: ' . (string)($res['error']['message'] ?? 'unknown');
        $say($msg);
        if (!$isCli) json_response(['ok' => false, 'error' => $msg, 'log' => $out], 502);
        exit(1);
    }
    foreach (($res['data'] ?? []) as $s) $stripeSubs[(string)$s['id']] = $s;
    $starting = !empty($res['data']) ? (string)end($res['data'])['id'] : null;
    $pages++;
} while (!empty($res['has_more']) && $pages < 20);
$say('Stripe reports ' . count($stripeSubs) . ' subscription(s) across all statuses.');

/* ---- 2. what we believe locally, Stripe-originated rows only --------- */
$localRows = [];
try {
    $st = $pdo->query(
        'SELECT account_id, is_premium, product_id, expires_at, stripe_customer_id, stripe_subscription_id
           FROM subscriptions
          WHERE stripe_subscription_id IS NOT NULL AND stripe_subscription_id <> ""'
    );
    foreach ($st->fetchAll() as $r) $localRows[(string)$r['stripe_subscription_id']] = $r;
} catch (Throwable $e) {
    $msg = 'Could not read the subscriptions table: ' . $e->getMessage();
    $say($msg);
    if (!$isCli) json_response(['ok' => false, 'error' => $msg, 'log' => $out], 500);
    exit(1);
}
$say('We hold ' . count($localRows) . ' Stripe-originated row(s) locally.');

/* ---- 3. where the two disagree --------------------------------------- */
$fixes = [];

foreach ($stripeSubs as $subId => $sub) {
    $want = stripe_desired_state($pdo, $sub);
    if ($want === null) {
        // Stripe has a subscription we cannot tie to an account: no
        // metadata.account_id and no customer we have ever seen. Report it,
        // never guess -- guessing here hands someone else's Premium away.
        $cust = is_array($sub['customer'] ?? null) ? ($sub['customer']['id'] ?? '') : (string)($sub['customer'] ?? '');
        $say('  ! ' . $subId . ' (' . (string)($sub['status'] ?? '?') . ', customer ' . ($cust ?: 'none')
             . ') cannot be matched to an account — left alone, needs a human.');
        continue;
    }
    $have = $localRows[$subId] ?? null;
    $havePremium = $have ? (int)$have['is_premium'] : null;
    $haveExpires = $have && $have['expires_at'] !== null ? (int)$have['expires_at'] : null;

    $missing   = $have === null;
    $wrongFlag = !$missing && $havePremium !== $want['is_premium'];
    // Expiry drift under a minute is just clock skew between two writes.
    $wrongDate = !$missing && (int)($haveExpires ?? 0) !== (int)($want['expires_at'] ?? 0)
                 && abs((int)($haveExpires ?? 0) - (int)($want['expires_at'] ?? 0)) > 60000;

    if (!$missing && !$wrongFlag && !$wrongDate) continue;

    $why = $missing ? 'no local row' : implode(' and ', array_filter([
        $wrongFlag ? ('is_premium ' . $havePremium . ' -> ' . $want['is_premium']) : null,
        $wrongDate ? ('expires_at ' . ($haveExpires === null ? 'null' : date('Y-m-d', (int)($haveExpires / 1000)))
                      . ' -> ' . ($want['expires_at'] === null ? 'null' : date('Y-m-d', (int)($want['expires_at'] / 1000)))) : null,
    ]));
    $fixes[] = ['sub' => $subId, 'account' => $want['account_id'], 'why' => $why, 'status' => $want['status']];
    if (!$dry) stripe_apply_subscription($pdo, $sub);
}

/* ---- 4. rows Stripe has forgotten ------------------------------------ */
foreach ($localRows as $subId => $row) {
    if (isset($stripeSubs[$subId])) continue;
    if ((int)$row['is_premium'] === 0) continue; // already off, nothing to do
    // Stripe has no such subscription at all and we still say premium. That
    // is a deletion we never heard about.
    $fixes[] = ['sub' => $subId, 'account' => (string)$row['account_id'],
                'why' => 'Stripe has no such subscription; is_premium 1 -> 0', 'status' => 'absent'];
    if (!$dry) {
        $pdo->prepare('UPDATE subscriptions SET is_premium = 0, updated_at = ? WHERE account_id = ? AND stripe_subscription_id = ?')
            ->execute([current_time_ms(), $row['account_id'], $subId]);
    }
}

/* ---- 5. report ------------------------------------------------------- */
if (!$fixes) {
    $say('In agreement — nothing to correct.');
} else {
    $say(($dry ? 'WOULD correct ' : 'Corrected ') . count($fixes) . ' row(s):');
    foreach ($fixes as $f) $say('  - ' . $f['account'] . '  [' . $f['status'] . ']  ' . $f['why'] . '  (' . $f['sub'] . ')');
    // Worth an email: every one of these is a person who had the wrong
    // answer until this run, and the cause is upstream of us.
    if (!$dry && defined('SUPPORT_EMAIL') && SUPPORT_EMAIL !== '') {
        send_mail_tracked(SUPPORT_EMAIL, 'Style-LORE: Stripe and the database disagreed (' . count($fixes) . ')', null,
            "The reconciler corrected these rows. Each one means a webhook never arrived — worth checking\n"
            . "Stripe > Developers > Webhooks for failed deliveries.\n\n" . implode("\n", $out) . "\n");
    }
}

if (!$isCli) json_response(['ok' => true, 'dryRun' => $dry, 'corrected' => count($fixes), 'log' => $out]);
