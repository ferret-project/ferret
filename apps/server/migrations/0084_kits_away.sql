ALTER TABLE `item` ADD `away_since` integer;--> statement-breakpoint
ALTER TABLE `item` ADD `away_note` text;--> statement-breakpoint
ALTER TABLE `item` ADD `away_kit_id` text REFERENCES tag(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `tag` ADD `kit` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `tag` ADD `kit_checked_at` integer;