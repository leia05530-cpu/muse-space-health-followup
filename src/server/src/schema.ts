import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

const createdAt = integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date());

export const medications = sqliteTable("medications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  spec: text("spec").notNull().default(""),
  dosage: text("dosage").notNull().default(""),
  perDay: real("per_day").notNull().default(1),
  stock: real("stock").notNull().default(0),
  unit: text("unit").notNull().default("片"),
  warnDays: integer("warn_days").notNull().default(7),
  note: text("note").notNull().default(""),
  createdAt,
});

export const appointments = sqliteTable("appointments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  time: text("time").notNull().default(""),
  hospital: text("hospital").notNull().default(""),
  department: text("department").notNull().default(""),
  doctor: text("doctor").notNull().default(""),
  purpose: text("purpose").notNull().default(""),
  status: text("status", { enum: ["upcoming", "done", "cancelled"] }).notNull().default("upcoming"),
  note: text("note").notNull().default(""),
  createdAt,
});

export const questions = sqliteTable("questions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  text: text("text").notNull(),
  priority: text("priority", { enum: ["high", "normal", "low"] }).notNull().default("normal"),
  asked: integer("asked").notNull().default(0),
  answer: text("answer").notNull().default(""),
  createdAt,
});

export const metrics = sqliteTable("metrics", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind").notNull(),
  value: real("value").notNull(),
  value2: real("value2"),
  unit: text("unit").notNull().default(""),
  date: text("date").notNull(),
  note: text("note").notNull().default(""),
  createdAt,
});

export const allergies = sqliteTable("allergies", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  allergen: text("allergen").notNull(),
  reaction: text("reaction").notNull().default(""),
  severity: text("severity").notNull().default("轻"),
  note: text("note").notNull().default(""),
  createdAt,
});

export const vaccines = sqliteTable("vaccines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  date: text("date").notNull().default(""),
  nextDate: text("next_date").notNull().default(""),
  dose: text("dose").notNull().default(""),
  note: text("note").notNull().default(""),
  createdAt,
});
