<?php
/**
 * GET /api/closet/feed?limit=N — the community-wide public closet feed:
 * Public closet items across ALL accounts, newest first. This is what
 * powers Community's "Closets" tab — anything an account marks Public
 * shows up here for everybody, not just on that account's own profile
 * page (see Kenneth's 2026-09-14 feedback: "if it's assigned to public,
 * then everybody in the community needs to see that").
 */
require_once __DIR__ . '/../includes/helpers.php';
require_method('GET');

$pdo = db();
ensure_closet_columns($pdo);
ensure_block_schema($pdo);

$limit = (int)($_GET['limit'] ?? 50);
if ($limit <= 0 || $limit > 200) $limit = 50;

// Unauthenticated, like the rest of this endpoint — viewerId only decides
// whose blocked accounts to leave out, and the feed is public either way.
$viewerId = isset($_GET['viewerId']) ? (string)$_GET['viewerId'] : null;
$blocked = suppressed_ids($pdo, $viewerId);
$blockSql = blocked_filter_sql($blocked, 'account_id');

/* ?mode=owners -> one row per person instead of one row per item.
 *
 *  The item feed below carries photo_data inline, as a full-size base64
 *  data URL per item. That is already the heaviest response the app makes,
 *  and a screen that only needs "who has a closet, how big, how recent"
 *  should not drag every photo on the site down the wire to draw a list of
 *  names. This mode sends one cover photo per PERSON rather than every
 *  photo from everybody.
 *
 *  (The real fix is storing a small thumbnail alongside photo_data at
 *  write time; until then, one cover each is the cheap 90%.) */
if ((string)($_GET['mode'] ?? '') === 'owners') {
    $stmt = $pdo->prepare(
        "SELECT account_id,
                COUNT(*)            AS items,
                MAX(created_at)     AS last_at,
                MAX(author_name)    AS author_name
           FROM closet_items
          WHERE visibility = 'public' AND admin_hidden = 0 AND deleted_at IS NULL
            AND account_id IS NOT NULL" . $blockSql . "
          GROUP BY account_id
          ORDER BY last_at DESC
          LIMIT 200"
    );
    $stmt->execute($blocked);
    $owners = $stmt->fetchAll();

    // The cover is each owner's most recent public item. Fetched per owner
    // rather than in the GROUP BY, because MAX(photo_data) would pick the
    // lexically largest blob, which is not a photo of anything in
    // particular -- it is whichever base64 string happens to sort last.
    $coverStmt = $pdo->prepare(
        "SELECT photo_data FROM closet_items
          WHERE account_id = ? AND visibility = 'public' AND admin_hidden = 0
            AND deleted_at IS NULL AND photo_data IS NOT NULL AND photo_data <> ''
          ORDER BY created_at DESC LIMIT 1"
    );
    $typeStmt = $pdo->prepare('SELECT kibbe_type_name FROM profiles WHERE id = ?');

    json_response(array_map(function ($r) use ($pdo, $coverStmt, $typeStmt) {
        $id = (string)$r['account_id'];
        $coverStmt->execute([$id]);
        $cover = $coverStmt->fetchColumn();
        $typeStmt->execute([$id]);
        $type = $typeStmt->fetchColumn();
        return [
            'accountId'     => $id,
            // display_name() so a renamed profile wins over the name
            // frozen onto the item rows when they were created.
            'name'          => display_name($pdo, $id, (string)($r['author_name'] ?? '')),
            'items'         => (int)$r['items'],
            'lastAt'        => (int)$r['last_at'],
            'kibbeTypeName' => $type !== false && $type !== null ? (string)$type : null,
            'cover'         => $cover !== false && $cover !== null && $cover !== '' ? (string)$cover : null,
        ];
    }, $owners));
}

$ownerOnly = (string)($_GET['owner'] ?? '');
$ownerSql = $ownerOnly !== '' ? ' AND account_id = ?' : '';

$stmt = $pdo->prepare(
    "SELECT id, account_id, client_id, description, photo_data, created_at, visibility, author_name
     FROM closet_items
     WHERE visibility = 'public' AND admin_hidden = 0 AND deleted_at IS NULL" . $blockSql . $ownerSql . "
     ORDER BY created_at DESC LIMIT $limit"
);
$stmt->execute($ownerOnly !== '' ? array_merge($blocked, [$ownerOnly]) : $blocked);
json_response(array_map(function ($r) use ($pdo) { return closet_item_to_public($r, $pdo); }, $stmt->fetchAll()));
