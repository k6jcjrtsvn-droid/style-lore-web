<?php
/**
 * api/admin/moderation — Kenneth's existing moderation queue page
 * (public_html/admin.html, predates this round of work) calls this
 * endpoint directly. It authenticates with the ADMIN_SECRET shared
 * secret already in config.php, sent as an "X-Admin-Secret" header — not
 * the ADMIN_KEY/`key` param scheme an earlier version of this file used,
 * which broke admin.html when it was uploaded. Matched to admin.html's
 * actual fetch() calls (verified against the live file), not guessed.
 *
 * GET ?type=comments -> the same queue for COMMENTS (added 2026-09-23
 *         with per-comment reporting; see api/post_report.php). A SEPARATE
 *         query rather than a new key on the existing response on purpose:
 *         admin.html's older deployed copy does `posts.map(...)` straight
 *         off a bare array, so turning the GET body into an object would
 *         have broken the live moderation page the moment this deployed.
 * POST { commentId, action } -> hide/dismiss one comment, same semantics.
 *
 * GET  ?type=closet&owner=<name, email or account id> -> public closet
 *   items, as { items: [...], owners: [...] }. owners says who matched the
 *   search and how many closet items each has, public and hidden, so that
 *   an empty list can tell "no such person" apart from "their closet is
 *   private" -- the device-supplied author_name on the row is not the name
 *   this page shows anywhere else, so searching it alone misleads.
 * POST { closetItemId, action: "hide" | "unhide" } -> set closet_items
 *   .admin_hidden. closetItemId is the SERVER row id (rowId in the GET
 *   above), not the app's own id for the item, which repeats per account.
 *
 *   This is not posts.hidden by another name. A closet item is synced from
 *   the member's device and the device's copy wins, so visibility and even
 *   deleted_at are rewritten on their next sync; admin_hidden is the one
 *   flag closet.php never touches. It removes the item from the Community
 *   Closets feed, from that member's public profile, from closet tips and
 *   from post comments -- but not from the member's own closet.
 *
 * GET  -> every post with at least one outstanding report (reportCount >
 *         0), most-reported first — both posts already auto-hidden by
 *         REPORT_HIDE_THRESHOLD (see post_report.php) and posts still
 *         under it but reported at least once, so Kenneth can review
 *         before it would auto-hide.
 * POST { postId, action: "hide" | "dismiss" } ->
 *   "hide"    sets hidden = 1 (an explicit moderator call, independent of
 *             the auto-hide threshold).
 *   "dismiss" un-hides it (hidden = 0) -- "I looked at this, it's fine" --
 *             including a post that was auto-hidden.
 *   Either action clears this post's reports (report_count reset to 0,
 *   its `reports` rows deleted) since a decision has been made and it
 *   shouldn't linger in the queue.
 */
require_once __DIR__ . '/../includes/helpers.php';

function require_admin_secret(): void {
    $sent = (string)($_SERVER['HTTP_X_ADMIN_SECRET'] ?? '');
    // ADMIN_SECRET is what admin.html sends; fall back to ADMIN_KEY (the
    // secret every other admin endpoint uses) so a config.php that only
    // defines one of them still works. An empty secret never matches.
    $secret = (defined('ADMIN_SECRET') && ADMIN_SECRET !== '') ? ADMIN_SECRET
            : ((defined('ADMIN_KEY') && ADMIN_KEY !== '') ? ADMIN_KEY : '');
    if ($secret === '' || $sent === '' || !hash_equals($secret, $sent)) {
        error_response('Not authorized.', 401);
    }
}

require_admin_secret();
$pdo = db();
ensure_block_schema($pdo);   // comments.hidden / report_count, comment_reports
ensure_closet_columns($pdo); // closet_items.admin_hidden

if ($_SERVER['REQUEST_METHOD'] === 'GET' && (string)($_GET['type'] ?? '') === 'closet') {
    // Public closet items, newest first. There is no report button on a
    // closet item, so unlike posts and comments there is no queue to work
    // through -- this is a browse-and-search list instead, which is why it
    // takes ?owner= and returns a small page at a time.
    //
    // Already-hidden items are included, or there would be no way to undo a
    // hide. The photo comes with the row because a garment cannot be judged
    // from its description, and photos are base64 in the database, so the
    // limit stays small on purpose.
    $owner = trim((string)($_GET['owner'] ?? ''));
    $limit = (int)($_GET['limit'] ?? 24);
    if ($limit < 1 || $limit > 60) $limit = 24;
    $like = '%' . $owner . '%';

    // Match the name the ADMIN sees, which is not the one stored on the row.
    // closet_items.author_name is whatever the device sent as visitorName at
    // sync time -- it can be blank, stale, or a name the member has since
    // changed. Everywhere the app shows a closet item it runs the owner
    // through display_name(), which reads profiles.name and only falls back
    // to the stored string. Searching author_name alone therefore misses
    // people who are plainly findable everywhere else in this page.
    $where = "ci.visibility = 'public' AND ci.admin_hidden IS NOT NULL AND ci.deleted_at IS NULL";
    $args  = [];
    if ($owner !== '') {
        $where .= " AND (COALESCE(p.name, '') LIKE ? OR ci.author_name LIKE ?
                         OR a.email LIKE ? OR ci.account_id = ?)";
        $args = [$like, $like, $like, $owner];
    }
    $stmt = $pdo->prepare(
        "SELECT ci.id, ci.account_id, ci.client_id, ci.description, ci.photo_data,
                ci.created_at, ci.visibility, ci.admin_hidden, ci.author_name
         FROM closet_items ci
         LEFT JOIN profiles p ON p.id = ci.account_id
         LEFT JOIN accounts a ON a.id = ci.account_id
         WHERE $where
         ORDER BY ci.created_at DESC LIMIT $limit"
    );
    $stmt->execute($args);
    $items = array_map(function ($r) use ($pdo) {
        $pub = closet_item_to_public($r, $pdo);
        // closet_item_to_public reports the APP's id for this item, which is
        // only unique within one account. Moderation addresses the server
        // row, so send that separately and act on it.
        $pub['rowId']       = (string)$r['id'];
        $pub['adminHidden'] = (int)$r['admin_hidden'] === 1;
        return $pub;
    }, $stmt->fetchAll());

    // Who matched, and what they actually have. Without this an empty result
    // is unreadable: "no public closet items" and "no such person" and "that
    // person's closet is all private" look identical, and the first guess is
    // always that the search is broken.
    $owners = [];
    if ($owner !== '') {
        $os = $pdo->prepare(
            "SELECT a.id, a.email, COALESCE(p.name, '') AS name,
                    (SELECT COUNT(*) FROM closet_items c
                      WHERE c.account_id = a.id AND c.deleted_at IS NULL) AS total,
                    (SELECT COUNT(*) FROM closet_items c
                      WHERE c.account_id = a.id AND c.deleted_at IS NULL
                        AND c.visibility = 'public') AS public_count,
                    (SELECT COUNT(*) FROM closet_items c
                      WHERE c.account_id = a.id AND c.deleted_at IS NULL
                        AND c.admin_hidden = 1) AS hidden_count
             FROM accounts a
             LEFT JOIN profiles p ON p.id = a.id
             WHERE COALESCE(p.name, '') LIKE ? OR a.email LIKE ? OR a.id = ?
             ORDER BY a.created_at DESC LIMIT 10"
        );
        $os->execute([$like, $like, $owner]);
        $owners = array_map(function ($r) {
            return [
                'accountId'   => $r['id'],
                'name'        => $r['name'],
                'email'       => $r['email'],
                'total'       => (int)$r['total'],
                'publicCount' => (int)$r['public_count'],
                'hiddenCount' => (int)$r['hidden_count'],
            ];
        }, $os->fetchAll());
    }

    // An object, not the bare array the posts and comments queues return:
    // this one has to say something when it finds nothing.
    json_response(['items' => $items, 'owners' => $owners]);
}

if ($_SERVER['REQUEST_METHOD'] === 'GET' && (string)($_GET['type'] ?? '') === 'comments') {
    // The post's caption comes along so a one-line comment can be judged in
    // context — "that's disgusting" reads very differently under a photo of
    // a coat than under a photo of a person.
    $stmt = $pdo->query(
        'SELECT c.id, c.post_id, c.author_name, c.text, c.report_count, c.hidden, c.created_at,
                p.caption AS post_caption, p.author_name AS post_author_name
         FROM comments c
         LEFT JOIN posts p ON p.id = c.post_id
         WHERE c.report_count > 0
         ORDER BY c.report_count DESC, c.created_at DESC
         LIMIT 200'
    );
    json_response(array_map(function ($r) {
        return [
            'id' => (int)$r['id'],
            'postId' => $r['post_id'],
            'authorName' => $r['author_name'],
            'text' => $r['text'],
            'reportCount' => (int)$r['report_count'],
            'hidden' => !empty($r['hidden']),
            'createdAt' => (int)$r['created_at'],
            'postCaption' => $r['post_caption'],
            'postAuthorName' => $r['post_author_name'],
        ];
    }, $stmt->fetchAll()));
}

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $stmt = $pdo->query(
        'SELECT id, author_name, caption, kibbe_tag, photo_url, video_file_url, report_count, created_at
         FROM posts WHERE report_count > 0 ORDER BY report_count DESC, created_at DESC LIMIT 200'
    );
    $rows = $stmt->fetchAll();
    json_response(array_map(function ($r) {
        return [
            'id' => $r['id'],
            'authorName' => $r['author_name'],
            'caption' => $r['caption'],
            'kibbeTag' => $r['kibbe_tag'],
            'photoUrl' => $r['photo_url'],
            'videoFileUrl' => $r['video_file_url'],
            'reportCount' => (int)$r['report_count'],
            'createdAt' => (int)$r['created_at'],
        ];
    }, $rows));
}

/* GET ?type=accounts&q=<name, email or id> -> matching accounts with
 * their current hidden state and a count of what they have posted, so an
 * admin can confirm they are switching off the right person before they
 * do it. Mirrors the closet owner search below it. */
if ($_SERVER['REQUEST_METHOD'] === 'GET' && (string)($_GET['type'] ?? '') === 'accounts') {
    ensure_account_hidden_column($pdo);
    $q = trim((string)($_GET['q'] ?? ''));
    $params = [];
    $where = '';
    if ($q !== '') {
        $like = '%' . $q . '%';
        $where = " WHERE (COALESCE(p.name, '') LIKE ? OR a.email LIKE ? OR a.id = ?)";
        $params = [$like, $like, $q];
    }
    $stmt = $pdo->prepare(
        "SELECT a.id, a.email, a.admin_hidden, p.name,
                (SELECT COUNT(*) FROM posts WHERE author_id = a.id) AS posts,
                (SELECT COUNT(*) FROM comments WHERE author_id = a.id) AS comments,
                (SELECT COUNT(*) FROM closet_items WHERE account_id = a.id AND deleted_at IS NULL) AS closet_items
           FROM accounts a
           LEFT JOIN profiles p ON p.id = a.id" . $where . "
          ORDER BY a.admin_hidden DESC, COALESCE(p.name, a.email) ASC
          LIMIT 100"
    );
    $stmt->execute($params);
    json_response(array_map(function ($r) {
        return [
            'id' => $r['id'],
            'name' => $r['name'] ?: null,
            'email' => $r['email'],
            'adminHidden' => (int)$r['admin_hidden'] === 1,
            'posts' => (int)$r['posts'],
            'comments' => (int)$r['comments'],
            'closetItems' => (int)$r['closet_items'],
        ];
    }, $stmt->fetchAll()));
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $body = request_json();
    $postId = (string)($body['postId'] ?? '');
    $commentId = isset($body['commentId']) ? (int)$body['commentId'] : 0;
    $action = (string)($body['action'] ?? '');
    $closetItemId = (string)($body['closetItemId'] ?? '');
    $accountId = (string)($body['accountId'] ?? '');

    /* Switch a whole account off, or back on.
     *
     *  One flag, and the account stops appearing everywhere at once --
     *  profile, posts, comments, closet items, closet tips, stories,
     *  follower lists, featured. Every one of those reads goes through
     *  suppressed_ids() (helpers.php), so this is a single switch rather
     *  than a sweep the admin has to remember to finish.
     *
     *  Nothing is deleted. The rows stay exactly where they are, which is
     *  what makes it reversible and means there is no export to keep. For
     *  real deletion there is account_delete.php, which is a different
     *  and irreversible thing. */
    if ($accountId !== '') {
        if (!in_array($action, ['hide', 'unhide'], true)) {
            error_response('Missing or invalid action.', 400);
        }
        ensure_account_hidden_column($pdo);
        $hidden = $action === 'hide' ? 1 : 0;
        $stmt = $pdo->prepare('UPDATE accounts SET admin_hidden = ? WHERE id = ?');
        $stmt->execute([$hidden, $accountId]);
        if ($stmt->rowCount() === 0) {
            // Either the id is wrong or it already held that value. Check,
            // rather than reporting a success that changed nothing.
            $exists = $pdo->prepare('SELECT admin_hidden FROM accounts WHERE id = ?');
            $exists->execute([$accountId]);
            if ($exists->fetch() === false) error_response('No account with that id.', 404);
        }
        json_response(['ok' => true, 'accountId' => $accountId, 'adminHidden' => $hidden === 1]);
    }

    if ($closetItemId !== '') {
        // 'unhide' rather than 'dismiss': there are no closet reports to
        // clear, so the only thing to undo is the hide itself.
        if (!in_array($action, ['hide', 'unhide'], true)) {
            error_response('Missing or invalid action.', 400);
        }
        $hidden = $action === 'hide' ? 1 : 0;
        $stmt = $pdo->prepare('UPDATE closet_items SET admin_hidden = ? WHERE id = ?');
        $stmt->execute([$hidden, $closetItemId]);
        if ($stmt->rowCount() === 0) {
            // Either the id is wrong or it already held that value. Say so
            // rather than reporting a success that changed nothing.
            $exists = $pdo->prepare('SELECT admin_hidden FROM closet_items WHERE id = ?');
            $exists->execute([$closetItemId]);
            $row = $exists->fetch();
            if ($row === false) error_response('No closet item with that id.', 404);
        }
        json_response(['ok' => true, 'adminHidden' => $hidden === 1]);
    }

    if ($commentId > 0) {
        if (!in_array($action, ['hide', 'dismiss'], true)) {
            error_response('Missing or invalid action.', 400);
        }
        $hidden = $action === 'hide' ? 1 : 0;
        $pdo->prepare('UPDATE comments SET hidden = ?, report_count = 0 WHERE id = ?')->execute([$hidden, $commentId]);
        $pdo->prepare('DELETE FROM comment_reports WHERE comment_id = ?')->execute([$commentId]);
        json_response(['ok' => true]);
    }

    if (!$postId || !in_array($action, ['hide', 'dismiss'], true)) {
        error_response('Missing or invalid postId/action.', 400);
    }

    $hidden = $action === 'hide' ? 1 : 0;
    $pdo->prepare('UPDATE posts SET hidden = ?, report_count = 0 WHERE id = ?')->execute([$hidden, $postId]);
    $pdo->prepare('DELETE FROM reports WHERE post_id = ?')->execute([$postId]);

    json_response(['ok' => true]);
}

error_response('Method not allowed.', 405);
