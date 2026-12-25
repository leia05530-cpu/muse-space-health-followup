import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const ok = z.object({ ok: z.literal(true), id: z.number() });
const okOnly = z.object({ ok: z.literal(true) });
const idArg = z.object({ id: z.number().int().positive() });

const medOut = z.object({
  id: z.number(), name: z.string(), spec: z.string(), dosage: z.string(),
  perDay: z.number(), stock: z.number(), unit: z.string(), warnDays: z.number(), note: z.string(),
});
const apptOut = z.object({
  id: z.number(), date: z.string(), time: z.string(), hospital: z.string(),
  department: z.string(), doctor: z.string(), purpose: z.string(),
  status: z.enum(["upcoming", "done", "cancelled"]), note: z.string(),
});
const qOut = z.object({
  id: z.number(), text: z.string(), priority: z.enum(["high", "normal", "low"]),
  asked: z.boolean(), answer: z.string(),
});
const metricOut = z.object({
  id: z.number(), kind: z.string(), value: z.number(), value2: z.number().nullable(),
  unit: z.string(), date: z.string(), note: z.string(),
});
const allergyOut = z.object({
  id: z.number(), allergen: z.string(), reaction: z.string(), severity: z.string(), note: z.string(),
});
const vaccineOut = z.object({
  id: z.number(), name: z.string(), date: z.string(), nextDate: z.string(), dose: z.string(), note: z.string(),
});

export const Actions = {
  getAll: defineAction({
    description: "读取全部健康记录：用药、复诊预约、问医生清单、指标、过敏与疫苗。",
    request: z.object({}),
    response: z.object({
      medications: z.array(medOut),
      appointments: z.array(apptOut),
      questions: z.array(qOut),
      metrics: z.array(metricOut),
      allergies: z.array(allergyOut),
      vaccines: z.array(vaccineOut),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [medications, appointments, questions, metrics, allergies, vaccines] = await Promise.all([
        db.select().from(schema.medications).orderBy(asc(schema.medications.id)),
        db.select().from(schema.appointments).orderBy(asc(schema.appointments.date), asc(schema.appointments.time)),
        db.select().from(schema.questions).orderBy(asc(schema.questions.asked), desc(schema.questions.id)),
        db.select().from(schema.metrics).orderBy(asc(schema.metrics.date), asc(schema.metrics.id)),
        db.select().from(schema.allergies).orderBy(asc(schema.allergies.id)),
        db.select().from(schema.vaccines).orderBy(asc(schema.vaccines.nextDate), asc(schema.vaccines.id)),
      ]);
      return {
        medications: medications.map((m) => ({ id: m.id, name: m.name, spec: m.spec, dosage: m.dosage, perDay: m.perDay, stock: m.stock, unit: m.unit, warnDays: m.warnDays, note: m.note })),
        appointments: appointments.map((a) => ({ id: a.id, date: a.date, time: a.time, hospital: a.hospital, department: a.department, doctor: a.doctor, purpose: a.purpose, status: a.status, note: a.note })),
        questions: questions.map((q) => ({ id: q.id, text: q.text, priority: q.priority, asked: q.asked === 1, answer: q.answer })),
        metrics: metrics.map((m) => ({ id: m.id, kind: m.kind, value: m.value, value2: m.value2, unit: m.unit, date: m.date, note: m.note })),
        allergies: allergies.map((a) => ({ id: a.id, allergen: a.allergen, reaction: a.reaction, severity: a.severity, note: a.note })),
        vaccines: vaccines.map((v) => ({ id: v.id, name: v.name, date: v.date, nextDate: v.nextDate, dose: v.dose, note: v.note })),
      };
    },
  }),

  saveMedication: defineAction({
    description: "新增或更新一种在用药物（含每日用量与当前余量）。",
    request: z.object({
      id: z.number().int().positive().optional(),
      name: z.string().trim().min(1, "请填药名").max(60),
      spec: z.string().trim().max(60).default(""),
      dosage: z.string().trim().max(80).default(""),
      perDay: z.number().min(0).max(100),
      stock: z.number().min(0).max(100000),
      unit: z.string().trim().min(1).max(10).default("片"),
      warnDays: z.number().int().min(0).max(365).default(7),
      note: z.string().trim().max(300).default(""),
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const values = { name: args.name, spec: args.spec, dosage: args.dosage, perDay: args.perDay, stock: args.stock, unit: args.unit, warnDays: args.warnDays, note: args.note };
      let id = args.id ?? 0;
      if (args.id) {
        await db.update(schema.medications).set(values).where(eq(schema.medications.id, args.id));
      } else {
        const [row] = await db.insert(schema.medications).values(values).returning();
        if (!row) throw new Error("保存失败，请重试");
        id = row.id;
      }
      ctx.invalidateQueries();
      return { ok: true, id };
    },
  }),

  adjustStock: defineAction({
    description: "调整药物余量：服药扣减或补药增加，delta 为正负数量。",
    request: z.object({ id: z.number().int().positive(), delta: z.number().min(-100000).max(100000) }),
    response: okOnly,
    async handler(ctx, args): Promise<z.infer<typeof okOnly>> {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.medications).where(eq(schema.medications.id, args.id));
      if (!row) throw new Error("没找到这味药");
      const next = Math.max(0, Math.round((row.stock + args.delta) * 100) / 100);
      await db.update(schema.medications).set({ stock: next }).where(eq(schema.medications.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteMedication: defineAction({
    description: "删除一种药物记录。",
    request: idArg, response: okOnly,
    async handler(ctx, args): Promise<z.infer<typeof okOnly>> {
      await ctx.db<typeof schema>().delete(schema.medications).where(eq(schema.medications.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveAppointment: defineAction({
    description: "新增或更新一次复诊预约。",
    request: z.object({
      id: z.number().int().positive().optional(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "请选择日期"),
      time: z.string().max(10).default(""),
      hospital: z.string().trim().max(60).default(""),
      department: z.string().trim().max(40).default(""),
      doctor: z.string().trim().max(40).default(""),
      purpose: z.string().trim().max(120).default(""),
      status: z.enum(["upcoming", "done", "cancelled"]).default("upcoming"),
      note: z.string().trim().max(500).default(""),
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const values = { date: args.date, time: args.time, hospital: args.hospital, department: args.department, doctor: args.doctor, purpose: args.purpose, status: args.status, note: args.note };
      let id = args.id ?? 0;
      if (args.id) {
        await db.update(schema.appointments).set(values).where(eq(schema.appointments.id, args.id));
      } else {
        const [row] = await db.insert(schema.appointments).values(values).returning();
        if (!row) throw new Error("保存失败，请重试");
        id = row.id;
      }
      ctx.invalidateQueries();
      return { ok: true, id };
    },
  }),

  deleteAppointment: defineAction({
    description: "删除一次复诊预约。",
    request: idArg, response: okOnly,
    async handler(ctx, args): Promise<z.infer<typeof okOnly>> {
      await ctx.db<typeof schema>().delete(schema.appointments).where(eq(schema.appointments.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveQuestion: defineAction({
    description: "新增或更新一条要问医生的问题，可记录医生答复。",
    request: z.object({
      id: z.number().int().positive().optional(),
      text: z.string().trim().min(1, "请写下问题").max(300),
      priority: z.enum(["high", "normal", "low"]).default("normal"),
      asked: z.boolean().default(false),
      answer: z.string().trim().max(1000).default(""),
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const values = { text: args.text, priority: args.priority, asked: args.asked ? 1 : 0, answer: args.answer };
      let id = args.id ?? 0;
      if (args.id) {
        await db.update(schema.questions).set(values).where(eq(schema.questions.id, args.id));
      } else {
        const [row] = await db.insert(schema.questions).values(values).returning();
        if (!row) throw new Error("保存失败，请重试");
        id = row.id;
      }
      ctx.invalidateQueries();
      return { ok: true, id };
    },
  }),

  deleteQuestion: defineAction({
    description: "删除一条问医生的问题。",
    request: idArg, response: okOnly,
    async handler(ctx, args): Promise<z.infer<typeof okOnly>> {
      await ctx.db<typeof schema>().delete(schema.questions).where(eq(schema.questions.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveMetric: defineAction({
    description: "记录一条健康指标（血压可用 value/value2 记收缩压与舒张压）。",
    request: z.object({
      id: z.number().int().positive().optional(),
      kind: z.string().trim().min(1, "请选指标").max(30),
      value: z.number().min(-10000).max(100000),
      value2: z.number().min(-10000).max(100000).nullable().default(null),
      unit: z.string().trim().max(20).default(""),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "请选择日期"),
      note: z.string().trim().max(200).default(""),
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const values = { kind: args.kind, value: args.value, value2: args.value2, unit: args.unit, date: args.date, note: args.note };
      let id = args.id ?? 0;
      if (args.id) {
        await db.update(schema.metrics).set(values).where(eq(schema.metrics.id, args.id));
      } else {
        const [row] = await db.insert(schema.metrics).values(values).returning();
        if (!row) throw new Error("保存失败，请重试");
        id = row.id;
      }
      ctx.invalidateQueries();
      return { ok: true, id };
    },
  }),

  deleteMetric: defineAction({
    description: "删除一条指标记录。",
    request: idArg, response: okOnly,
    async handler(ctx, args): Promise<z.infer<typeof okOnly>> {
      await ctx.db<typeof schema>().delete(schema.metrics).where(eq(schema.metrics.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveAllergy: defineAction({
    description: "新增或更新一条过敏记录。",
    request: z.object({
      id: z.number().int().positive().optional(),
      allergen: z.string().trim().min(1, "请填过敏原").max(60),
      reaction: z.string().trim().max(200).default(""),
      severity: z.string().trim().max(10).default("轻"),
      note: z.string().trim().max(300).default(""),
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const values = { allergen: args.allergen, reaction: args.reaction, severity: args.severity, note: args.note };
      let id = args.id ?? 0;
      if (args.id) {
        await db.update(schema.allergies).set(values).where(eq(schema.allergies.id, args.id));
      } else {
        const [row] = await db.insert(schema.allergies).values(values).returning();
        if (!row) throw new Error("保存失败，请重试");
        id = row.id;
      }
      ctx.invalidateQueries();
      return { ok: true, id };
    },
  }),

  deleteAllergy: defineAction({
    description: "删除一条过敏记录。",
    request: idArg, response: okOnly,
    async handler(ctx, args): Promise<z.infer<typeof okOnly>> {
      await ctx.db<typeof schema>().delete(schema.allergies).where(eq(schema.allergies.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveVaccine: defineAction({
    description: "新增或更新一条疫苗接种记录，可含下次接种日期。",
    request: z.object({
      id: z.number().int().positive().optional(),
      name: z.string().trim().min(1, "请填疫苗名").max(60),
      date: z.string().max(10).default(""),
      nextDate: z.string().max(10).default(""),
      dose: z.string().trim().max(40).default(""),
      note: z.string().trim().max(300).default(""),
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const values = { name: args.name, date: args.date, nextDate: args.nextDate, dose: args.dose, note: args.note };
      let id = args.id ?? 0;
      if (args.id) {
        await db.update(schema.vaccines).set(values).where(eq(schema.vaccines.id, args.id));
      } else {
        const [row] = await db.insert(schema.vaccines).values(values).returning();
        if (!row) throw new Error("保存失败，请重试");
        id = row.id;
      }
      ctx.invalidateQueries();
      return { ok: true, id };
    },
  }),

  deleteVaccine: defineAction({
    description: "删除一条疫苗记录。",
    request: idArg, response: okOnly,
    async handler(ctx, args): Promise<z.infer<typeof okOnly>> {
      await ctx.db<typeof schema>().delete(schema.vaccines).where(eq(schema.vaccines.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
