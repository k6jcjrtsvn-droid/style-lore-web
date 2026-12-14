<?php
require_once __DIR__ . '/../includes/helpers.php';

$pdo = db();

/** Shape follow rows for the client, dropping hidden accounts and rows
 *  whose account id is empty (legacy follows written before author ids
 *  existed). Names go through display_name() so a rename wins over the
 *  name frozen onto the follow row. */
function follow_rows_to_public(PDO $pdo, array $rows, array $hidden): array {
    $out = [];
    foreach ($rows as $r) {
        $id = (string)($r['id'] ?? '');
        if ($id === '' || in_array($id, $hidden, true)) continue;
        $out[] = [
            'id' => $id,
            'name' => display_name($pdo, $id, (string)($r['name'] ?? '')),
            'avatarUrl' => $r['avatar_url'] ?? null,
        ];
    }
    return $out;
}

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $followerId = (string)($_GET['followerId'] ?? '');
    $followingId = (string)($_GET['followingId'] ?? '');

    // A hidden account should not show up in anyone's follower or
    // following list either -- that is a name and a link to a profile
    // that no longer loads.
    $hidden = hidden_account_ids($pdo);

    /* ?detail=1 returns [{id, name, avatarUrl}] instead of bare ids, for
     * the tappable Followers / Following lists on a profile.
     *
     * Without it the client had ids and nothing else, and drawing a list
     * of people would have meant one profile request per row. The follows
     * table has stored both names since it was created, and the avatar is
     * one LEFT JOIN, so the whole list is a single query.
     *
     * display_name() is still applied on top: follower_name was frozen
     * onto the row when the follow happened, so somebody who has renamed
     * themselves since would otherwise appear under their old name.
     *
     * The bare-id shape is unchanged and still the default -- existing
     * callers build a Set from it to decide whether a Follow button is
     * on, and must not start receiving objects. */
    $detail = (string)($_GET['detail'] ?? '') === '1';

    if ($followerId !== '') {
        // Who does this person follow?
        if ($detail) {
            $stmt = $pdo->prepare(
                'SELECT f.following_id AS id, f.following_name AS name, p.avatar_url
                   FROM follows f
                   LEFT JOIN profiles p ON p.id = f.following_id
                  WHERE f.follower_id = ?
                  ORDER BY f.created_at DESC LIMIT 500'
            );
            $stmt->execute([$followerId]);
            json_response(follow_rows_to_public($pdo, $stmt->fetchAll(), $hidden));
        }
        $stmt = $pdo->prepare('SELECT following_id FROM follows WHERE follower_id = ?');
        $stmt->execute([$followerId]);
        $ids = array_column($stmt->fetchAll(), 'following_id');
        json_response(array_values(array_diff($ids, $hidden)));
    }
    if ($followingId !== '') {
        // Who follows this person?
        if ($detail) {
            $stmt = $pdo->prepare(
                'SELECT f.follower_id AS id, f.follower_name AS name, p.avatar_url
                   FROM follows f
                   LEFT JOIN profiles p ON p.id = f.follower_id
                  WHERE f.following_id = ?
                  ORDER BY f.created_at DESC LIMIT 500'
            );
            $stmt->execute([$followingId]);
            json_response(follow_rows_to_public($pdo, $stmt->fetchAll(), $hidden));
        }
        $stmt = $pdo->prepare('SELECT follower_id FROM follows WHERE following_id = ?');
        $stmt->execute([$followingId]);
        $ids = array_column($stmt->fetchAll(), 'follower_id');
        json_response(array_values(array_diff($ids, $hidden)));
    }
    json_response([]);
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $body = request_json();
    $followerId = (string)($body['followerId'] ?? '');
    $followingId = (string)($body['followingId'] ?? '');

    if (!$followerId || !$followingId || $followerId === $followingId) {
        error_response('Invalid follow request.', 400);
    }

    // Ownership check — only the follower themself can create the edge.
    require_owner($pdo, $followerId, (string)($body['authToken'] ?? ''));

    // Following someone who blocked you (or whom you blocked) would put
    // their posts back in your feed through the follow graph.
    ensure_block_schema($pdo);
    if (is_blocked_pair($pdo, $followerId, $followingId)) {
        error_response('You cannot follow this account.', 403);
    }

    // Names come from the profiles table, never from the client.
    $followerName = profile_identity($pdo, $followerId)['name'];
    $followingName = profile_identity($pdo, $followingId)['name'];

    $id = $followerId . '__' . $followingId;
    $check = $pdo->prepare('SELECT id FROM follows WHERE id = ?');
    $check->execute([$id]);
    if ($check->fetch()) json_response(['ok' => true]);

    $ins = $pdo->prepare(
        'INSERT INTO follows (id, follower_id, follower_name, following_id, following_name, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    $ins->execute([$id, $followerId, $followerName, $followingId, $followingName, current_time_ms()]);

    $avatarStmt = $pdo->prepare('SELECT avatar_url FROM profiles WHERE id = ?');
    $avatarStmt->execute([$followerId]);
    $followerAvatar = ($row = $avatarStmt->fetch()) ? $row['avatar_url'] : null;
    create_notification($pdo, $followingId, $followerId, $followerName, $followerAvatar, 'follow', $followerName . ' started following you.', ['actorId' => $followerId], 86400);

    json_response(['ok' => true], 201);
}

error_response('Method not allowed.', 405);
