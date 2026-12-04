CREATE TABLE `reading_server` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`sign_in_sealed` text,
	`allow_local` integer DEFAULT false NOT NULL,
	`version` text,
	`titles` integer,
	`to_check` integer DEFAULT 0 NOT NULL,
	`last_sync_at` integer,
	`last_error` text,
	`failing_since` integer,
	`created_by` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `reading_server_household_idx` ON `reading_server` (`household_id`);--> statement-breakpoint
CREATE TABLE `reading_server_person` (
	`server_id` text NOT NULL,
	`user_id` text NOT NULL,
	`household_id` text NOT NULL,
	`sign_in_sealed` text NOT NULL,
	`remote_user` text,
	`last_sync_at` integer,
	`last_error` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`server_id`, `user_id`),
	FOREIGN KEY (`server_id`) REFERENCES `reading_server`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`household_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `reading_source` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`server_id` text NOT NULL,
	`external_id` text NOT NULL,
	`format` text NOT NULL,
	`title` text NOT NULL,
	`authors` text DEFAULT '[]' NOT NULL,
	`isbn` text,
	`series` text,
	`position` real,
	`open_path` text,
	`title_key` text NOT NULL,
	`item_id` text,
	`matched_by` text,
	`refused` text DEFAULT '[]' NOT NULL,
	`last_seen_at` integer NOT NULL,
	`gone_since` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`server_id`) REFERENCES `reading_server`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `item`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reading_source_server_external` ON `reading_source` (`server_id`,`external_id`);--> statement-breakpoint
CREATE INDEX `reading_source_item_idx` ON `reading_source` (`item_id`);--> statement-breakpoint
CREATE INDEX `reading_source_isbn_idx` ON `reading_source` (`household_id`,`isbn`);--> statement-breakpoint
CREATE INDEX `reading_source_title_idx` ON `reading_source` (`household_id`,`title_key`);