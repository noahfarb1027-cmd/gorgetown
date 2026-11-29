-- Fewer geese (play-test feedback): the goose store items are retired. Real Canada geese stay as wildlife by Beebe Lake
-- and the creeks, and one avatar item stays on sale: the Goose plush charm (charm_goose).
--
-- Retired, not deleted: rows stay so every reference keeps resolving: owned copies (inventory / owned_decor), market
-- trade history (market_trades.item_id), saved dorm layouts, and the story's decor gifts (story_quests.gift, e.g. the
-- year-4 care package grants goose_plush). buy_item / buy_decor already refuse rows with enabled = false; the client
-- hides retired items from the Store, creator and market list unless the player owns one (shared/cosmetics.ts and
-- shared/decor.ts `retired`, keep in sync).

update public.items set enabled = false where id = 'charm_goose_gold';
update public.decor_items set enabled = false where id in ('neon_goose', 'goose_plush');
