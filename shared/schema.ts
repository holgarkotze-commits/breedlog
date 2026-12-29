import { pgTable, text, serial, integer, boolean, timestamp, decimal, date, varchar, jsonb, uniqueIndex } from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Export Auth & Chat models
export * from "./models/auth";
export * from "./models/chat";

// Import users table for foreign key references
import { users, accounts } from "./models/auth";

// === MATING GROUPS ===
export const matingGroups = pgTable("mating_groups", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id), // User ownership - CRITICAL for data isolation
  name: text("name").notNull(),
  ramId: integer("ram_id").notNull(),
  eweIds: integer("ewe_ids").array(), // Array of ewe IDs in this mating group
  dateIn: date("date_in").notNull(),
  dateOut: date("date_out"),
  lambingSeason: text("lambing_season"), // e.g. 26A
  environmentGroup: text("environment_group"),
  managementGroup: text("management_group"),
  status: text("status").default("active"), // active, closed
  notes: text("notes"),
});

export const matingGroupsRelations = relations(matingGroups, ({ one, many }) => ({
  ram: one(animals, {
    fields: [matingGroups.ramId],
    references: [animals.id],
    relationName: "matingGroupRam",
  }),
  breedingEvents: many(breedingEvents),
}));

export const insertMatingGroupSchema = createInsertSchema(matingGroups).omit({ id: true, userId: true });


// === ANIMALS ===
export const animals = pgTable("animals", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id), // User ownership - CRITICAL for data isolation
  // Identification
  tagId: text("tag_id").notNull(), // Ear tag - removed unique constraint, now unique per user
  rawTag: text("raw_tag"),
  tattooId: text("tattoo_id"), // Tattoo
  electronicId: text("electronic_id"), // RFID
  studPrefix: text("stud_prefix"),
  name: text("name"),
  
  // Basic Info
  sex: text("sex").notNull(), // ram, ewe, wether
  breed: text("breed").default("Meatmaster"),
  classification: text("classification").default("unclassified"), // stud, commercial, slaughter_cull, unclassified
  animalSource: text("animal_source").default("unknown_not_recorded"), // born_on_farm, bought_in, unknown_not_recorded
  status: text("status").default("active"), // active, sold, dead, culled, lost
  photo: text("photo"), // URL/Path to photo
  
  // Lamb Management Fields
  lambStatus: text("lamb_status").default("active"), // active, moved_to_ewes, moved_to_rams, culled, sold, deceased
  ramLambClass: text("ram_lamb_class"), // stud, commercial, cull, unclassified (only for ram lambs)
  ramType: text("ram_type"), // breeding_ram, stud_ram, commercial_ram (only when moved to rams)
  ramBreedingStatus: text("ram_breeding_status"), // breeding_ram, marketable_ram, not_selected, unknown
  cullConfirmed: boolean("cull_confirmed").default(false),
  cullDate: date("cull_date"),
  cullReason: text("cull_reason"),
  removalReason: text("removal_reason"), // sold, deceased, culled, transferred
  
  // Birth & Parentage
  birthDate: date("birth_date"),
  birthStatus: text("birth_status"), // single, twin, triplet
  damId: integer("dam_id"), 
  sireId: integer("sire_id"),
  externalDamInfo: text("external_dam_info"), // For dam not in system
  externalSireInfo: text("external_sire_info"), // For sire not in system
  
  // Documents
  evaluationDocument: text("evaluation_document"), // Base64 PDF/image of evaluation
  
  // Grouping & Stamboek Info
  lambingSeason: text("lambing_season"), // e.g. 24A
  environmentGroup: text("environment_group"), // Veld, Lands
  managementGroup: text("management_group"), // 1, 2, 3
  
  // Performance (Specific Stamboek fields)
  birthWeight: decimal("birth_weight"),
  birthWeightEstimated: boolean("birth_weight_estimated").default(false),
  currentWeight: decimal("current_weight"), // Latest known weight
  
  weight100Day: decimal("weight_100_day"),
  weight100DayDate: date("weight_100_day_date"),
  weight100DayEstimated: boolean("weight_100_day_estimated").default(false),
  
  weight270Day: decimal("weight_270_day"),
  weight270DayDate: date("weight_270_day_date"),
  
  weaningStatus: text("weaning_status"), // "Twin died before weaning", etc.
  
  // Ownership
  breederName: text("breeder_name"),
  ownerName: text("owner_name"),
  farmName: text("farm_name"),
  location: text("location"), // Camp/Location
  
  // Notes
  notes: text("notes"),
  
  // Timestamps
  createdAt: timestamp("created_at").defaultNow(),
  
  // Sync Hardening
  clientId: varchar("client_id", { length: 64 }).unique(),
  vectorClock: jsonb("vector_clock"),
  lastSyncedAt: timestamp("last_synced_at"),
});

export const animalsRelations = relations(animals, ({ one, many }) => ({
  dam: one(animals, {
    fields: [animals.damId],
    references: [animals.id],
    relationName: "damRelation",
  }),
  sire: one(animals, {
    fields: [animals.sireId],
    references: [animals.id],
    relationName: "sireRelation",
  }),
  offspringAsDam: many(animals, { relationName: "damRelation" }),
  offspringAsSire: many(animals, { relationName: "sireRelation" }),
  breedingEventsAsEwe: many(breedingEvents, { relationName: "eweRelation" }),
  breedingEventsAsRam: many(breedingEvents, { relationName: "ramRelation" }),
  matingGroupsAsRam: many(matingGroups, { relationName: "matingGroupRam" }),
  performanceRecords: many(performanceRecords),
  healthRecords: many(healthRecords),
  evaluations: many(evaluations),
  images: many(animalImages),
}));

export const insertAnimalSchema = createInsertSchema(animals).omit({ id: true, userId: true, createdAt: true, vectorClock: true, lastSyncedAt: true });

// === EID SCAN EVENTS ===
export const eidScanEvents = pgTable("eid_scan_events", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id),
  animalId: integer("animal_id").references(() => animals.id),
  electronicIdRaw: text("electronic_id_raw").notNull(),
  readerSource: text("reader_source"),
  readerSessionId: text("reader_session_id"),
  scannedAt: timestamp("scanned_at").notNull().defaultNow(),
  matched: boolean("matched").notNull().default(false),
  matchMethod: text("match_method"),
  payload: jsonb("payload"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const eidScanEventsRelations = relations(eidScanEvents, ({ one }) => ({
  animal: one(animals, {
    fields: [eidScanEvents.animalId],
    references: [animals.id],
  }),
}));

export const insertEidScanEventSchema = createInsertSchema(eidScanEvents).omit({
  id: true,
  userId: true,
  createdAt: true,
});


// === ANIMAL IMAGES ===
// Stores multiple images per animal in their dedicated "Images" folder
export const animalImages = pgTable("animal_images", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id), // User ownership
  animalId: integer("animal_id").notNull(),
  imageData: text("image_data").notNull(), // Base64 encoded image
  fileName: text("file_name").notNull(),
  caption: text("caption"), // Optional caption/description
  uploadedAt: timestamp("uploaded_at").defaultNow(),
});

export const animalImagesRelations = relations(animalImages, ({ one }) => ({
  animal: one(animals, {
    fields: [animalImages.animalId],
    references: [animals.id],
  }),
}));

export const insertAnimalImageSchema = createInsertSchema(animalImages).omit({ id: true, userId: true, uploadedAt: true });
export type InsertAnimalImage = z.infer<typeof insertAnimalImageSchema>;
export type AnimalImage = typeof animalImages.$inferSelect;


// === BREEDING EVENTS ===
export const breedingEvents = pgTable("breeding_events", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id), // User ownership
  eweId: integer("ewe_id").notNull(),
  ramId: integer("ram_id").notNull(),
  matingGroupId: integer("mating_group_id"), // Optional link to group
  matingDate: date("mating_date").notNull(),
  matingType: text("mating_type").notNull(), // natural, AI, hand-mated
  lambingDate: date("lambing_date"),
  lambCount: integer("lamb_count"),
  notes: text("notes"),
  
  // Sync Hardening
  clientId: varchar("client_id", { length: 64 }).unique(),
  vectorClock: jsonb("vector_clock"),
  lastSyncedAt: timestamp("last_synced_at"),
});

export const breedingEventsRelations = relations(breedingEvents, ({ one, many }) => ({
  ewe: one(animals, {
    fields: [breedingEvents.eweId],
    references: [animals.id],
    relationName: "eweRelation",
  }),
  ram: one(animals, {
    fields: [breedingEvents.ramId],
    references: [animals.id],
    relationName: "ramRelation",
  }),
  matingGroup: one(matingGroups, {
    fields: [breedingEvents.matingGroupId],
    references: [matingGroups.id],
  }),
  offspring: many(offspring),
}));

export const insertBreedingEventSchema = createInsertSchema(breedingEvents).omit({ id: true, userId: true, clientId: true, vectorClock: true, lastSyncedAt: true });


// === OFFSPRING ===
// Links a breeding event to the resulting lamb(s)
export const offspring = pgTable("offspring", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id), // User ownership
  breedingEventId: integer("breeding_event_id").notNull(),
  lambId: integer("lamb_id").notNull(),
});

export const offspringRelations = relations(offspring, ({ one }) => ({
  breedingEvent: one(breedingEvents, {
    fields: [offspring.breedingEventId],
    references: [breedingEvents.id],
  }),
  lamb: one(animals, {
    fields: [offspring.lambId],
    references: [animals.id],
  }),
}));

export const insertOffspringSchema = createInsertSchema(offspring).omit({ id: true, userId: true });


// === PERFORMANCE RECORDS ===
export const performanceRecords = pgTable("performance_records", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id), // User ownership
  animalId: integer("animal_id").notNull(),
  date: date("date").notNull(),
  weight: decimal("weight"),
  ageDays: integer("age_days"),
  type: text("type"), // 100-day, 270-day, ad-hoc, weaning
  traitNotes: text("trait_notes"),
  notes: text("notes"),
});

export const performanceRecordsRelations = relations(performanceRecords, ({ one }) => ({
  animal: one(animals, {
    fields: [performanceRecords.animalId],
    references: [animals.id],
  }),
}));

export const insertPerformanceRecordSchema = createInsertSchema(performanceRecords).omit({ id: true, userId: true });


// === HEALTH RECORDS ===
export const healthRecords = pgTable("health_records", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id), // User ownership
  animalId: integer("animal_id").notNull(),
  date: date("date").notNull(),
  treatment: text("treatment").notNull(),
  medication: text("medication"),
  dosage: text("dosage"),
  vet: text("vet"),
  withdrawalPeriod: text("withdrawal_period"),
  notes: text("notes"),
});

export const healthRecordsRelations = relations(healthRecords, ({ one }) => ({
  animal: one(animals, {
    fields: [healthRecords.animalId],
    references: [animals.id],
  }),
}));

export const insertHealthRecordSchema = createInsertSchema(healthRecords).omit({ id: true, userId: true });


// === EVALUATIONS (Manual) ===
export const evaluations = pgTable("evaluations", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id), // User ownership
  animalId: integer("animal_id").notNull(),
  date: date("date").defaultNow(),
  evaluator: text("evaluator"), // manual or AI
  headScore: integer("head_score"), // 1-6
  frontScore: integer("front_score"), // 1-6
  middleScore: integer("middle_score"), // 1-6
  rearScore: integer("rear_score"), // 1-6
  overallType: text("overall_type"), // Euro, Afro, Middle
  comments: text("comments"),
});

export const evaluationsRelations = relations(evaluations, ({ one }) => ({
  animal: one(animals, {
    fields: [evaluations.animalId],
    references: [animals.id],
  }),
}));

export const insertEvaluationSchema = createInsertSchema(evaluations).omit({ id: true, userId: true });


// === AI VALUATIONS ===
export const aiValuations = pgTable("ai_valuations", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id), // User ownership
  animalId: integer("animal_id").notNull(),
  valuationText: text("valuation_text").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const aiValuationsRelations = relations(aiValuations, ({ one }) => ({
  animal: one(animals, {
    fields: [aiValuations.animalId],
    references: [animals.id],
  }),
}));

export const insertAiValuationSchema = createInsertSchema(aiValuations).omit({ id: true, createdAt: true });


// === EXPLICIT TYPES ===
export type MatingGroup = typeof matingGroups.$inferSelect;
export type InsertMatingGroup = z.infer<typeof insertMatingGroupSchema>;
export type Animal = typeof animals.$inferSelect;
export type InsertAnimal = z.infer<typeof insertAnimalSchema>;
export type BreedingEvent = typeof breedingEvents.$inferSelect;
export type InsertBreedingEvent = z.infer<typeof insertBreedingEventSchema>;
export type Offspring = typeof offspring.$inferSelect;
export type InsertOffspring = z.infer<typeof insertOffspringSchema>;
export type PerformanceRecord = typeof performanceRecords.$inferSelect;
export type InsertPerformanceRecord = z.infer<typeof insertPerformanceRecordSchema>;
export type HealthRecord = typeof healthRecords.$inferSelect;
export type InsertHealthRecord = z.infer<typeof insertHealthRecordSchema>;
export type Evaluation = typeof evaluations.$inferSelect;
export type InsertEvaluation = z.infer<typeof insertEvaluationSchema>;
export type AiValuation = typeof aiValuations.$inferSelect;
export type InsertAiValuation = z.infer<typeof insertAiValuationSchema>;
export type EidScanEvent = typeof eidScanEvents.$inferSelect;
export type InsertEidScanEvent = z.infer<typeof insertEidScanEventSchema>;

export type AnimalWithRelations = Animal & {
  dam?: Animal | null;
  sire?: Animal | null;
  offspringAsDam?: Animal[];
  offspringAsSire?: Animal[];
  evaluations?: Evaluation[];
  /** Resolved grandparent records — populated by GET /api/animals/:id server-side join. */
  grandparents?: {
    paternalGrandsire?: Animal | null;
    paternalGranddam?: Animal | null;
    maternalGrandsire?: Animal | null;
    maternalGranddam?: Animal | null;
  } | null;
};

// === FARM SETTINGS ===
export const farmSettings = pgTable("farm_settings", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id), // User ownership - one farm per user
  farmName: text("farm_name").notNull(),
  studName: text("stud_name"),
  studPrefix: text("stud_prefix"),
  ownerName: text("owner_name"),
  ownerEmail: text("owner_email"),
  ownerPhone: text("owner_phone"),
  farmAddress: text("farm_address"),
  farmLocation: text("farm_location"),
  membershipNumber: text("membership_number"),
  registrationNumber: text("registration_number"),
  logoUrl: text("logo_url"),
  logoSize: text("logo_size").default("medium"), // small, medium, large, custom
  logoWidth: integer("logo_width"), // custom width in pixels
  logoHeight: integer("logo_height"), // custom height in pixels
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertFarmSettingsSchema = createInsertSchema(farmSettings).omit({ id: true, userId: true, createdAt: true, updatedAt: true });
export type FarmSettings = typeof farmSettings.$inferSelect;
export type InsertFarmSettings = z.infer<typeof insertFarmSettingsSchema>;

// Documents table for uploaded files
export const documents = pgTable("documents", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id), // User ownership
  fileName: text("file_name").notNull(),
  fileType: text("file_type").notNull(), // pdf, image, csv, etc.
  fileUrl: text("file_url").notNull(), // base64 data URL
  fileSize: integer("file_size"), // size in bytes
  category: text("category").default("general"), // general, animal, breeding, health
  description: text("description"),
  animalId: integer("animal_id").references(() => animals.id),
  createdAt: timestamp("created_at").defaultNow(),
  
  // Sync Hardening
  clientId: varchar("client_id", { length: 64 }).unique(),
  vectorClock: jsonb("vector_clock"),
  lastSyncedAt: timestamp("last_synced_at"),
});

export const insertDocumentSchema = createInsertSchema(documents).omit({ id: true, userId: true, createdAt: true, clientId: true, vectorClock: true, lastSyncedAt: true });
export type Document = typeof documents.$inferSelect;
export type InsertDocument = z.infer<typeof insertDocumentSchema>;

// Exported documents tracking for Records filing system
export const exportedDocuments = pgTable("exported_documents", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id), // User ownership
  name: text("name").notNull(),
  documentType: text("document_type").notNull(), // herd, individual, mating, culled, sold, productivity
  subfolder: text("subfolder").notNull(), // matches documentType or specific category
  animalId: integer("animal_id").references(() => animals.id),
  metadata: jsonb("metadata"),
  exportedAt: timestamp("exported_at").defaultNow(),
});

export const insertExportedDocumentSchema = createInsertSchema(exportedDocuments).omit({ id: true, userId: true, exportedAt: true });
export type ExportedDocument = typeof exportedDocuments.$inferSelect;
export type InsertExportedDocument = z.infer<typeof insertExportedDocumentSchema>;

// === FLOCK HEALTH EVENTS ===
// Master event record for flock-wide health treatments
export const flockHealthEvents = pgTable("flock_health_events", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id), // User ownership
  eventName: text("event_name").notNull().default("Health Treatment"), // User-defined label for the event
  eventType: text("event_type").default("observation_symptom"),
  eventDate: date("event_date").notNull(),
  productName: text("product_name").notNull(),
  route: text("route").notNull(),
  dose: text("dose"),
  nextFollowUpDate: date("next_follow_up_date"),
  withdrawalPeriodNotes: text("withdrawal_period_notes"),
  treatAllAnimals: boolean("treat_all_animals").default(false),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const flockHealthEventsRelations = relations(flockHealthEvents, ({ many }) => ({
  treatments: many(flockHealthTreatments),
}));

export const insertFlockHealthEventSchema = createInsertSchema(flockHealthEvents).omit({ id: true, userId: true, createdAt: true });
export type FlockHealthEvent = typeof flockHealthEvents.$inferSelect;
export type InsertFlockHealthEvent = z.infer<typeof insertFlockHealthEventSchema>;

// === FLOCK HEALTH TREATMENTS ===
// Individual treatment rows per animal
export const flockHealthTreatments = pgTable("flock_health_treatments", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id), // User ownership
  eventId: integer("event_id").notNull().references(() => flockHealthEvents.id),
  animalId: integer("animal_id").notNull().references(() => animals.id),
  quantity: decimal("quantity"), // ml
  route: text("route"), // can override event route
  notes: text("notes"),
});

export const flockHealthTreatmentsRelations = relations(flockHealthTreatments, ({ one }) => ({
  event: one(flockHealthEvents, {
    fields: [flockHealthTreatments.eventId],
    references: [flockHealthEvents.id],
  }),
  animal: one(animals, {
    fields: [flockHealthTreatments.animalId],
    references: [animals.id],
  }),
}));

export const insertFlockHealthTreatmentSchema = createInsertSchema(flockHealthTreatments).omit({ id: true, userId: true });
export type FlockHealthTreatment = typeof flockHealthTreatments.$inferSelect;
export type InsertFlockHealthTreatment = z.infer<typeof insertFlockHealthTreatmentSchema>;

// === SYSTEM SETTINGS ===
// Global application settings stored in database (not hardcoded)
export const systemSettings = pgTable("system_settings", {
  id: serial("id").primaryKey(),
  key: varchar("key", { length: 64 }).notNull().unique(), // Setting key (e.g., "max_testers")
  value: text("value").notNull(), // Setting value (stored as string, parsed by app)
  description: text("description"), // Description of what this setting does
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertSystemSettingSchema = createInsertSchema(systemSettings).omit({ id: true, updatedAt: true });
export type SystemSetting = typeof systemSettings.$inferSelect;

// Prepared annual PayToday candidate. No startup migration applies this table.
// Provider intent tokens are encrypted inside state; never exposed by API schemas.
export const breedlogPaymentOrders = pgTable("breedlog_payment_orders", {
  id: varchar("id", { length: 64 }).primaryKey(),
  workspace: varchar("workspace", { length: 160 }).notNull(),
  snapshot: jsonb("snapshot").notNull(),
  state: jsonb("state").notNull(),
  paymentHash: varchar("payment_hash", { length: 64 }).unique(),
}, table => [
  // Keep the prepared SQL invoice guard when db:push reconciles this schema.
  uniqueIndex("breedlog_unique_provider_invoice")
    .on(sql`(${table.snapshot}->>'providerInvoice')`)
    .where(sql`${table.snapshot}->>'providerInvoice' IS NOT NULL`),
  uniqueIndex("breedlog_one_unresolved_annual_checkout").on(table.workspace)
    .where(sql`COALESCE(${table.state}->>'status','') NOT IN ('paid','revoked') AND (${table.state}->>'checkoutResolved') IS DISTINCT FROM 'true'`),
]);

export const breedlogProviderTransactions = pgTable("breedlog_provider_transactions", {
  transactionHash: varchar("transaction_hash", { length: 64 }).primaryKey(),
  binding: jsonb("binding").notNull(),
});
export type InsertSystemSetting = z.infer<typeof insertSystemSettingSchema>;

// === FIELD TEST ISSUE REPORTS ===
export const fieldIssues = pgTable("field_issues", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").references(() => users.id), // nullable — allows unauthenticated reports
  inviteCodeRef: varchar("invite_code_ref", { length: 64 }), // safe code reference (not secret)
  title: text("title").notNull(),
  description: text("description").notNull(),
  area: varchar("area", { length: 64 }).notNull(), // app area e.g. "My Herd", "Sync"
  severity: varchar("severity", { length: 20 }).notNull().default("medium"), // low|medium|high|blocking
  deviceType: varchar("device_type", { length: 20 }), // phone|desktop|tablet
  appMode: varchar("app_mode", { length: 20 }), // installed|browser|unknown
  contactName: text("contact_name"), // optional user name/contact
  currentRoute: text("current_route"), // page the user was on
  appVersion: text("app_version"), // version label at time of report
  status: varchar("status", { length: 20 }).notNull().default("new"), // new|reviewing|in_progress|fixed|closed
  adminNotes: text("admin_notes"),
  emailSent: boolean("email_sent").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertFieldIssueSchema = createInsertSchema(fieldIssues).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  status: true,
  adminNotes: true,
  emailSent: true,
});
export type FieldIssue = typeof fieldIssues.$inferSelect;
export type InsertFieldIssue = z.infer<typeof insertFieldIssueSchema>;

// === BETA ACCESS - INVITE CODES ===
export const inviteCodes = pgTable("invite_codes", {
  id: serial("id").primaryKey(),
  code: varchar("code", { length: 32 }).notNull().unique(), // Non-guessable unique code
  status: text("status").notNull().default("active"), // active, revoked, expired
  expiresAt: timestamp("expires_at").notNull(), // When the code expires
  maxUses: integer("max_uses").notNull().default(1), // Maximum number of uses (typically 1)
  usesCount: integer("uses_count").notNull().default(0), // Current number of uses
  maxDevices: integer("max_devices").notNull().default(1), // Max devices per code (typically 1)
  notes: text("notes"), // Admin notes about who this code is for
  createdAt: timestamp("created_at").notNull().defaultNow(),
  lastValidatedAt: timestamp("last_validated_at"), // Last time any user validated with this code
});

export const insertInviteCodeSchema = createInsertSchema(inviteCodes).omit({ id: true, createdAt: true, usesCount: true, lastValidatedAt: true });
export type InviteCode = typeof inviteCodes.$inferSelect;
export type InsertInviteCode = z.infer<typeof insertInviteCodeSchema>;

// === GENETICS MODULE ===

export const bloodlines = pgTable("bloodlines", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id),
  name: text("name").notNull(),
  type: text("type").default("unknown"), // sire_line, dam_line, external_line, foundation_line, terminal_line, maternal_line, composite_line, unknown
  originFarmOrBreeder: text("origin_farm_or_breeder"),
  foundationAnimalId: integer("foundation_animal_id"),
  selectedTraits: text("selected_traits"),
  knownWeaknesses: text("known_weaknesses"),
  notes: text("notes"),
  status: text("status").default("active"), // active, archived, under_observation
  evidenceStatus: text("evidence_status").default("unknown"), // proven, promising, unproven, unknown
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertBloodlineSchema = createInsertSchema(bloodlines).omit({ id: true, userId: true, createdAt: true });
export type Bloodline = typeof bloodlines.$inferSelect;
export type InsertBloodline = z.infer<typeof insertBloodlineSchema>;

export const geneticLines = pgTable("genetic_lines", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id),
  lineName: text("line_name").notNull(),
  lineGoal: text("line_goal"),
  primaryTraits: text("primary_traits"),
  selectionNotes: text("selection_notes"),
  activeStatus: boolean("active_status").default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertGeneticLineSchema = createInsertSchema(geneticLines).omit({ id: true, userId: true, createdAt: true });
export type GeneticLine = typeof geneticLines.$inferSelect;
export type InsertGeneticLine = z.infer<typeof insertGeneticLineSchema>;

export const animalBloodlines = pgTable("animal_bloodlines", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id),
  animalId: integer("animal_id").notNull().references(() => animals.id),
  bloodlineId: integer("bloodline_id").notNull().references(() => bloodlines.id),
  role: text("role").default("primary"), // primary, secondary, sire_line, dam_line
  geneticLineId: integer("genetic_line_id"),
  breedingSystem: text("breeding_system"), // pure_breeding, out_breeding, inbreeding, linebreeding, crossbreeding, terminal_crossing, rotational_crossing, roto_terminal_crossing, grading_up, composite_breeding
  sourceConfidence: text("source_confidence").default("unknown"), // known, partially_known, assumed, unknown
  notes: text("notes"),
  assignedAt: timestamp("assigned_at").defaultNow(),
});

export const insertAnimalBloodlineSchema = createInsertSchema(animalBloodlines).omit({ id: true, userId: true, assignedAt: true });
export type AnimalBloodline = typeof animalBloodlines.$inferSelect;
export type InsertAnimalBloodline = z.infer<typeof insertAnimalBloodlineSchema>;

// === BETA ACCESS - USER ACTIVATIONS ===
// Links a user to their invite code and tracks their access status
export const userActivations = pgTable("user_activations", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id).unique(), // One activation per user
  inviteCodeId: integer("invite_code_id").notNull().references(() => inviteCodes.id),
  deviceId: varchar("device_id", { length: 64 }).notNull(), // Unique device identifier
  deviceType: varchar("device_type", { length: 20 }).notNull().default("desktop"), // 'desktop' or 'mobile'
  status: text("status").notNull().default("active"), // active, revoked, expired
  activatedAt: timestamp("activated_at").notNull().defaultNow(),
  lastOnlineCheck: timestamp("last_online_check").notNull().defaultNow(), // Last successful online validation
  offlineGraceStart: timestamp("offline_grace_start"), // When offline grace period started (null = currently online)
});

export const userActivationsRelations = relations(userActivations, ({ one }) => ({
  user: one(users, {
    fields: [userActivations.userId],
    references: [users.id],
  }),
  inviteCode: one(inviteCodes, {
    fields: [userActivations.inviteCodeId],
    references: [inviteCodes.id],
  }),
}));

export const insertUserActivationSchema = createInsertSchema(userActivations).omit({ id: true, activatedAt: true, lastOnlineCheck: true });
export type UserActivation = typeof userActivations.$inferSelect;
export type InsertUserActivation = z.infer<typeof insertUserActivationSchema>;

// One aggregate for guests and one row per managed downloader. Paid customer
// membership is projected from billing records, never maintained by the client.
export const guideDownloads = pgTable("guide_downloads", {
  audience: text("audience").primaryKey(),
  accountId: varchar("account_id").references(() => accounts.id, { onDelete: "cascade" }),
  tour: integer("tour").notNull().default(0),
  manual: integer("manual").notNull().default(0),
  last: timestamp("last_request", { withTimezone: true }).notNull().defaultNow(),
});

// === ACTIVITY TELEMETRY ===

export const userActivityEvents = pgTable("user_activity_events", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id", { length: 128 }).notNull(),
  deviceId: varchar("device_id", { length: 64 }),
  eventType: varchar("event_type", { length: 64 }).notNull(),
  eventCategory: varchar("event_category", { length: 64 }),
  route: text("route"),
  feature: text("feature"),
  metadata: jsonb("metadata"),
  occurredAt: timestamp("occurred_at").notNull().defaultNow(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type ActivityEvent = typeof userActivityEvents.$inferSelect;
export type InsertActivityEvent = typeof userActivityEvents.$inferInsert;

export const userAppSessions = pgTable("user_app_sessions", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id", { length: 128 }).notNull(),
  deviceId: varchar("device_id", { length: 64 }),
  sessionId: varchar("session_id", { length: 128 }).notNull().unique(),
  startedAt: timestamp("started_at").notNull().defaultNow(),
  lastHeartbeatAt: timestamp("last_heartbeat_at").notNull().defaultNow(),
  endedAt: timestamp("ended_at"),
  durationSeconds: integer("duration_seconds"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type AppSession = typeof userAppSessions.$inferSelect;

// Admin activity dashboard types
export interface AdminActivityUser {
  userId: string;
  deviceId: string;
  deviceType: string | null;
  inviteCode: string | null;
  activatedAt: Date | null;
  lastSeen: Date | null;
  lastSync: Date | null;
  lastSessionStart: Date | null;
  lastSessionEnd: Date | null;
  estimatedTimeSpentSeconds: number;
  sessionCount: number;
  activityScore: number;
  exportDownloadCount: number;
  lastFeatureUsed: string | null;
  status: string;
}

export interface AdminActivitySummary {
  totalActivatedUsers: number;
  activeToday: number;
  activeLast7Days: number;
  recentlySeen: number;
  usersWithSyncActivity: number;
  usersWithNoActivity: number;
  totalSessions: number;
  avgSessionDurationSeconds: number;
  exportDownloadCount: number;
  mostActiveTesters: AdminActivityUser[];
}

export interface AdminActivityUserDetail extends AdminActivityUser {
  recentEvents: ActivityEvent[];
  sessions7d: AppSession[];
}
