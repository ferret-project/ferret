CREATE TABLE `item_read` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`user_id` text NOT NULL,
	`item_id` text NOT NULL,
	`format` text NOT NULL,
	`started_on` text,
	`finished_on` text,
	`outcome` text DEFAULT 'finished' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `item`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `item_read_person_idx` ON `item_read` (`household_id`,`user_id`,`finished_on`);--> statement-breakpoint
CREATE INDEX `item_read_item_idx` ON `item_read` (`item_id`);--> statement-breakpoint
CREATE TABLE `item_reader` (
	`household_id` text NOT NULL,
	`user_id` text NOT NULL,
	`item_id` text NOT NULL,
	`status` text DEFAULT 'none' NOT NULL,
	`to_read` integer DEFAULT false NOT NULL,
	`rating` integer,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`user_id`, `item_id`),
	FOREIGN KEY (`household_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `item`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `item_reader_household_idx` ON `item_reader` (`household_id`,`user_id`,`status`);--> statement-breakpoint
CREATE TABLE `reading_progress` (
	`household_id` text NOT NULL,
	`user_id` text NOT NULL,
	`item_id` text NOT NULL,
	`format` text NOT NULL,
	`percent` real,
	`page` integer,
	`seconds` integer,
	`source` text DEFAULT 'hand' NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`user_id`, `item_id`, `format`),
	FOREIGN KEY (`household_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `item`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `item` ADD `collection_number` real;--> statement-breakpoint
ALTER TABLE `item` ADD `collection_label` text;