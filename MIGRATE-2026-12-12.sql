-- Style-LORE -- moderation flag for closet items.
--
-- Closet items can be made public (visibility = 'public'), and public ones
-- are served to everybody by api/closet_feed.php as the Community Closets
-- feed. Until now there was no way to take one down: posts and comments
-- have posts.hidden / comments.hidden and an admin queue, closets had
-- nothing, and api/closet_visibility.php was removed on 2026-09-12.
--
-- Flipping visibility in the database by hand does NOT work, because the
-- closet is a two-way sync and the device's copy wins: api/closet.php
-- rewrites visibility (and clears deleted_at) from whatever the member's
-- app sends on its next sync. admin_hidden is never read or written by
-- that sync, so it is the only flag that holds.
--
-- Safe to run more than once. ensure_closet_columns() in
-- includes/helpers.php applies the same change at runtime, so deploying
-- the PHP is enough on its own -- this file is for the record and for
-- anyone setting a database up from schema.sql.

ALTER TABLE closet_items
  ADD COLUMN IF NOT EXISTS admin_hidden TINYINT(1) NOT NULL DEFAULT 0;
