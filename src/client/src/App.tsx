import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import {
  CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type Data = ApiResponse<typeof api, "getAll">;
type Med = Data["medications"][number];
type Appt = Data["appointments"][number];
type Question = Data["questions"][number];
type Metric = Data["metrics"][number];
type Allergy = Data["allergies"][number];
type Vaccine = Data["vaccines"][number];

type Tab = "home" | "meds" | "appts" | "questions" | "metrics" | "records";
type Modal =
  | { type: "med"; item?: Med }
  | { type: "appt"; item?: Appt }
  | { type: "question"; item?: Question }
  | { type: "metric"; item?: Metric }
  | { type: "allergy"; item?: Allergy }
  | { type: "vaccine"; item?: Vaccine }
  | null;

const TABS: { key: Tab; label: string }[] = [
  { key: "home", label: "总览" },
  { key: "meds", label: "用药" },
  { key: "appts", label: "复诊" },
  { key: "questions", label: "问医生" },
  { key: "metrics", label: "指标" },
  { key: "records", label: "过敏·疫苗" },
];

function todayStr(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function daysUntil(dateStr: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const a = new Date(`${todayStr()}T00:00:00`).getTime();
  const b = new Date(`${dateStr}T00:00:00`).getTime();
  return Math.round((b - a) / 86400000);
}
function fmtDate(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || "—";
  const d = new Date(`${dateStr}T00:00:00`);
  const week = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()] ?? "";
  return `${d.getMonth() + 1}月${d.getDate()}日 ${week}`;
}
function countdownLabel(days: number | null): string {
  if (days === null) return "";
  if (days === 0) return "就是今天";
  if (days === 1) return "明天";
  if (days > 1) return `还有 ${days} 天`;
  if (days === -1) return "昨天";
  return `已过 ${-days} 天`;
}
function medDaysLeft(m: Med): number | null {
  if (m.perDay <= 0) return null;
  return Math.floor(m.stock / m.perDay);
}
function num(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

const inputCls =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";
const labelCls = "block text-sm font-medium text-[var(--dim)] mb-1";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className={labelCls}>{label}</span>
      {children}
    </div>
  );
}

function Empty({ text, actionLabel, onAction }: { text: string; actionLabel: string; onAction: () => void }) {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-5 py-8 text-center">
      <p className="text-sm text-[var(--dim)]">{text}</p>
      <button
        type="button"
        onClick={onAction}
        className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2 text-sm font-semibold text-[var(--on-accent)]"
      >
        {actionLabel}
      </button>
    </div>
  );
}

function DeleteButton({ label, onDelete }: { label: string; onDelete: () => void }) {
  const [confirm, setConfirm] = useState(false);
  if (!confirm) {
    return (
      <button type="button" aria-label={`删除${label}`} onClick={() => setConfirm(true)}
        className="rounded-full px-3 py-1 text-sm text-[var(--dim)]">
        删除
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-1">
      <button type="button" aria-label={`确认删除${label}`} onClick={onDelete}
        className="rounded-full bg-[var(--danger)] px-3 py-1 text-sm font-semibold text-white">
        确认删除
      </button>
      <button type="button" aria-label="取消删除" onClick={() => setConfirm(false)}
        className="rounded-full px-2 py-1 text-sm text-[var(--dim)]">
        取消
      </button>
    </span>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("home");
  const [modal, setModal] = useState<Modal>(null);
  const query = useQuery({ queryKey: ["all"], queryFn: () => api.getAll({}) });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["all"] });

  const adjust = useMutation({
    mutationFn: (args: { id: number; delta: number }) => api.adjustStock(args),
    onSettled: invalidate,
  });
  const del = useMutation({
    mutationFn: async (args: { kind: string; id: number }) => {
      if (args.kind === "med") return api.deleteMedication({ id: args.id });
      if (args.kind === "appt") return api.deleteAppointment({ id: args.id });
      if (args.kind === "question") return api.deleteQuestion({ id: args.id });
      if (args.kind === "metric") return api.deleteMetric({ id: args.id });
      if (args.kind === "allergy") return api.deleteAllergy({ id: args.id });
      return api.deleteVaccine({ id: args.id });
    },
    onSettled: invalidate,
  });
  const toggleQuestion = useMutation({
    mutationFn: (q: Question) =>
      api.saveQuestion({ id: q.id, text: q.text, priority: q.priority, asked: !q.asked, answer: q.answer }),
    onSettled: invalidate,
  });
  const setApptStatus = useMutation({
    mutationFn: (args: { a: Appt; status: Appt["status"] }) =>
      api.saveAppointment({
        id: args.a.id, date: args.a.date, time: args.a.time, hospital: args.a.hospital,
        department: args.a.department, doctor: args.a.doctor, purpose: args.a.purpose,
        status: args.status, note: args.a.note,
      }),
    onSettled: invalidate,
  });

  const data = query.data;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-4 pb-44 pt-4">
        {query.isPending && <p className="py-16 text-center text-sm text-[var(--dim)]">正在打开病历夹…</p>}
        {query.error && (
          <div className="py-16 text-center">
            <p className="text-sm text-[var(--danger)]">没能读取记录，请重试。</p>
            <button type="button" onClick={() => query.refetch()}
              className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2 text-sm font-semibold text-[var(--on-accent)]">
              重新加载
            </button>
          </div>
        )}
        {data && tab === "home" && (
          <Home data={data} go={setTab} open={setModal} />
        )}
        {data && tab === "meds" && (
          <Meds data={data} open={setModal}
            onAdjust={(id, delta) => adjust.mutate({ id, delta })}
            onDelete={(id) => del.mutate({ kind: "med", id })} />
        )}
        {data && tab === "appts" && (
          <Appts data={data} open={setModal}
            onStatus={(a, status) => setApptStatus.mutate({ a, status })}
            onDelete={(id) => del.mutate({ kind: "appt", id })} />
        )}
        {data && tab === "questions" && (
          <Questions data={data} open={setModal}
            onToggle={(q) => toggleQuestion.mutate(q)}
            onDelete={(id) => del.mutate({ kind: "question", id })} />
        )}
        {data && tab === "metrics" && (
          <Metrics data={data} open={setModal}
            onDelete={(id) => del.mutate({ kind: "metric", id })} />
        )}
        {data && tab === "records" && (
          <Records data={data} open={setModal}
            onDelete={(kind, id) => del.mutate({ kind, id })} />
        )}
      </main>

      <nav aria-label="健康复诊台导航"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--border)] bg-[var(--surface)] pb-safe">
        <div className="mx-auto grid max-w-3xl grid-cols-6">
          {TABS.map((t) => (
            <button key={t.key} type="button" aria-label={t.label} aria-current={tab === t.key ? "page" : undefined}
              onClick={() => setTab(t.key)}
              className={`py-3 text-sm ${tab === t.key ? "font-bold text-[var(--accent)]" : "text-[var(--dim)]"}`}>
              {t.label}
            </button>
          ))}
        </div>
      </nav>

      {modal && (
        <Sheet title={sheetTitle(modal)} onClose={() => setModal(null)}>
          <ModalForm modal={modal} onDone={() => { setModal(null); invalidate(); }} />
        </Sheet>
      )}
    </div>
  );
}

function sheetTitle(modal: NonNullable<Modal>): string {
  const editing = "item" in modal && modal.item !== undefined;
  const names: Record<string, string> = {
    med: "药物", appt: "复诊预约", question: "问医生的问题",
    metric: "指标记录", allergy: "过敏记录", vaccine: "疫苗记录",
  };
  return `${editing ? "编辑" : "新增"}${names[modal.type] ?? ""}`;
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/45 sm:items-center" role="dialog" aria-label={title}>
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-[var(--bg)] p-5 pb-safe sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-xl font-bold">{title}</h2>
          <button type="button" aria-label="关闭" onClick={onClose}
            className="rounded-full bg-[var(--surface2)] px-3 py-1 text-sm text-[var(--dim)]">
            关闭
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 mt-7 flex items-center justify-between">
      <h2 className="font-display text-lg font-bold">{children}</h2>
      {action}
    </div>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} onClick={onClick}
      className="rounded-full bg-[var(--accent)] px-4 py-1.5 text-sm font-semibold text-[var(--on-accent)]">
      + {label}
    </button>
  );
}

function Home({ data, go, open }: { data: Data; go: (t: Tab) => void; open: (m: Modal) => void }) {
  const next = data.appointments.find(
    (a) => a.status === "upcoming" && (daysUntil(a.date) ?? -1) >= 0,
  );
  const lowMeds = data.medications.filter((m) => {
    const d = medDaysLeft(m);
    return d !== null && d <= m.warnDays;
  });
  const unasked = data.questions.filter((q) => !q.asked);
  const latestByKind = useMemo(() => {
    const map = new Map<string, Metric>();
    for (const m of data.metrics) map.set(m.kind, m);
    return [...map.values()].slice(0, 4);
  }, [data.metrics]);
  const nextVaccine = data.vaccines.find(
    (v) => { const d = v.nextDate ? daysUntil(v.nextDate) : null; return d !== null && d >= -30 && d <= 90; },
  );
  const severe = data.allergies.filter((a) => a.severity === "重");
  const isEmpty =
    data.medications.length === 0 && data.appointments.length === 0 &&
    data.questions.length === 0 && data.metrics.length === 0;

  return (
    <div>
      <p className="text-sm text-[var(--dim)]">{fmtDate(todayStr())}</p>
      <h1 className="font-display mt-1 text-3xl font-bold leading-tight">复诊前，先看这页</h1>

      {severe.length > 0 && (
        <button type="button" onClick={() => go("records")}
          className="mt-4 w-full rounded-2xl border border-[var(--danger)] bg-[var(--surface)] px-4 py-3 text-left">
          <span className="text-sm font-bold text-[var(--danger)]">⚠ 重度过敏：</span>
          <span className="text-sm">{severe.map((a) => a.allergen).join("、")}，就诊时务必告知医生</span>
        </button>
      )}

      {/* 下次复诊票据 */}
      <div className="mt-5 overflow-hidden rounded-3xl bg-[var(--accent)] text-[var(--on-accent)]">
        {next ? (
          <button type="button" onClick={() => go("appts")} className="block w-full px-5 py-5 text-left"
            aria-label="查看下次复诊详情">
            <p className="text-sm opacity-80">下次复诊 · {countdownLabel(daysUntil(next.date))}</p>
            <p className="font-display mt-1 text-3xl font-bold">
              {fmtDate(next.date)}{next.time ? ` ${next.time}` : ""}
            </p>
            <p className="mt-2 text-base">
              {[next.hospital, next.department, next.doctor].filter(Boolean).join(" · ") || "未填医院科室"}
            </p>
            {next.purpose && <p className="mt-1 text-sm opacity-85">{next.purpose}</p>}
          </button>
        ) : (
          <div className="px-5 py-5">
            <p className="text-sm opacity-80">下次复诊</p>
            <p className="font-display mt-1 text-2xl font-bold">还没有安排</p>
            <button type="button" onClick={() => open({ type: "appt" })}
              className="mt-3 rounded-full bg-[var(--surface)] px-4 py-1.5 text-sm font-semibold text-[var(--accent)]">
              + 记一次预约
            </button>
          </div>
        )}
      </div>

      {lowMeds.length > 0 && (
        <div className="mt-4 rounded-2xl border border-[var(--warn)] bg-[var(--surface)] px-4 py-3">
          <p className="text-sm font-bold text-[var(--warn)]">药快不够了</p>
          <ul className="mt-1 space-y-1">
            {lowMeds.map((m) => (
              <li key={m.id} className="flex justify-between text-sm">
                <span>{m.name}</span>
                <span className={(medDaysLeft(m) ?? 99) <= 3 ? "font-bold text-[var(--danger)]" : ""}>
                  还够 {medDaysLeft(m)} 天
                </span>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => go("meds")} className="mt-2 text-sm font-semibold text-[var(--accent)]">
            去看用药 →
          </button>
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-3">
        <button type="button" onClick={() => go("questions")}
          className="rounded-2xl bg-[var(--surface)] px-4 py-4 text-left" aria-label="查看问医生清单">
          <p className="text-sm text-[var(--dim)]">待问医生</p>
          <p className="mt-1 text-3xl font-bold">{unasked.length}<span className="ml-1 text-base font-normal text-[var(--dim)]">个问题</span></p>
          {unasked[0] && <p className="mt-1 line-clamp-2 text-sm text-[var(--dim)]">{unasked[0].text}</p>}
        </button>
        <button type="button" onClick={() => go("meds")}
          className="rounded-2xl bg-[var(--surface)] px-4 py-4 text-left" aria-label="查看用药余量">
          <p className="text-sm text-[var(--dim)]">在用药物</p>
          <p className="mt-1 text-3xl font-bold">{data.medications.length}<span className="ml-1 text-base font-normal text-[var(--dim)]">种</span></p>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {lowMeds.length > 0 ? `${lowMeds.length} 种需要补药` : data.medications.length ? "余量都还够" : "尚未添加"}
          </p>
        </button>
      </div>

      {latestByKind.length > 0 && (
        <>
          <SectionTitle action={
            <button type="button" onClick={() => go("metrics")} className="text-sm font-semibold text-[var(--accent)]">看趋势 →</button>
          }>最近指标</SectionTitle>
          <div className="grid grid-cols-2 gap-3">
            {latestByKind.map((m) => (
              <div key={m.kind} className="rounded-2xl bg-[var(--surface)] px-4 py-3">
                <p className="text-sm text-[var(--dim)]">{m.kind} · {fmtDate(m.date)}</p>
                <p className="mt-0.5 text-2xl font-bold">
                  {num(m.value)}{m.value2 !== null ? `/${num(m.value2)}` : ""}
                  <span className="ml-1 text-sm font-normal text-[var(--dim)]">{m.unit}</span>
                </p>
              </div>
            ))}
          </div>
        </>
      )}

      {nextVaccine && (
        <button type="button" onClick={() => go("records")}
          className="mt-4 w-full rounded-2xl bg-[var(--surface)] px-4 py-3 text-left" aria-label="查看疫苗记录">
          <span className="text-sm text-[var(--dim)]">疫苗提醒 · </span>
          <span className="text-sm font-semibold">{nextVaccine.name}</span>
          <span className="text-sm text-[var(--dim)]"> 下次 {fmtDate(nextVaccine.nextDate)}（{countdownLabel(daysUntil(nextVaccine.nextDate))}）</span>
        </button>
      )}

      {isEmpty && (
        <div className="mt-6 rounded-2xl bg-[var(--surface)] px-5 py-5">
          <p className="font-display text-lg font-bold">从第一条记录开始</p>
          <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
            把正在吃的药、下次复诊日期、想问医生的问题记下来，余量天数和倒计时会自动算好，复诊前打开这页就能核对。
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <AddButton label="添加药物" onClick={() => open({ type: "med" })} />
            <AddButton label="记复诊" onClick={() => open({ type: "appt" })} />
            <AddButton label="记问题" onClick={() => open({ type: "question" })} />
          </div>
        </div>
      )}
    </div>
  );
}

function Meds({ data, open, onAdjust, onDelete }: {
  data: Data; open: (m: Modal) => void;
  onAdjust: (id: number, delta: number) => void; onDelete: (id: number) => void;
}) {
  const [refill, setRefill] = useState<Record<number, string>>({});
  return (
    <div>
      <SectionTitle action={<AddButton label="添加药物" onClick={() => open({ type: "med" })} />}>
        用药与余量
      </SectionTitle>
      {data.medications.length === 0 ? (
        <Empty text="还没有药物记录。添加后会按每日用量自动算出还够吃几天，低于提醒天数时在总览告警。"
          actionLabel="添加第一种药" onAction={() => open({ type: "med" })} />
      ) : (
        <ul className="space-y-3">
          {data.medications.map((m) => {
            const days = medDaysLeft(m);
            const low = days !== null && days <= m.warnDays;
            const critical = days !== null && days <= 3;
            return (
              <li key={m.id} className="rounded-2xl bg-[var(--surface)] px-4 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-lg font-bold">{m.name}
                      {m.spec && <span className="ml-2 text-sm font-normal text-[var(--dim)]">{m.spec}</span>}
                    </p>
                    <p className="mt-0.5 text-sm text-[var(--dim)]">
                      {m.dosage || `每日 ${num(m.perDay)} ${m.unit}`}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={`text-2xl font-bold ${critical ? "text-[var(--danger)]" : low ? "text-[var(--warn)]" : ""}`}>
                      {days === null ? "—" : `${days} 天`}
                    </p>
                    <p className="text-xs text-[var(--dim)]">余 {num(m.stock)} {m.unit}</p>
                  </div>
                </div>
                {low && (
                  <p className={`mt-2 text-sm font-semibold ${critical ? "text-[var(--danger)]" : "text-[var(--warn)]"}`}>
                    {days === 0 ? "已经没药了，尽快补药" : `余量偏低，记得在复诊时开药或提前补药`}
                  </p>
                )}
                {m.note && <p className="mt-1 text-sm text-[var(--dim)]">{m.note}</p>}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button type="button" aria-label={`${m.name}服药一次`}
                    onClick={() => onAdjust(m.id, -Math.max(m.perDay / Math.max(1, Math.round(m.perDay)), 0) || -1)}
                    className="rounded-full bg-[var(--accent)] px-4 py-1.5 text-sm font-semibold text-[var(--on-accent)]">
                    已服一次
                  </button>
                  <span className="inline-flex items-center gap-1">
                    <input aria-label={`${m.name}补药数量`} inputMode="decimal" placeholder="补药数"
                      value={refill[m.id] ?? ""}
                      onChange={(e) => setRefill({ ...refill, [m.id]: e.target.value })}
                      className="w-20 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm outline-none" />
                    <button type="button" aria-label={`${m.name}确认补药`}
                      onClick={() => {
                        const v = Number(refill[m.id]);
                        if (v > 0) { onAdjust(m.id, v); setRefill({ ...refill, [m.id]: "" }); }
                      }}
                      className="rounded-full bg-[var(--surface2)] px-3 py-1.5 text-sm font-semibold">
                      补药
                    </button>
                  </span>
                  <span className="ml-auto inline-flex items-center">
                    <button type="button" aria-label={`编辑${m.name}`} onClick={() => open({ type: "med", item: m })}
                      className="rounded-full px-3 py-1 text-sm text-[var(--dim)]">编辑</button>
                    <DeleteButton label={m.name} onDelete={() => onDelete(m.id)} />
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-4 text-xs leading-relaxed text-[var(--dim)]">
        「已服一次」按每日用量均分扣减；用量不规律时直接编辑余量更准。本页只做记录提醒，不替代医嘱。
      </p>
    </div>
  );
}

function Appts({ data, open, onStatus, onDelete }: {
  data: Data; open: (m: Modal) => void;
  onStatus: (a: Appt, s: Appt["status"]) => void; onDelete: (id: number) => void;
}) {
  const upcoming = data.appointments.filter((a) => a.status === "upcoming");
  const past = data.appointments.filter((a) => a.status !== "upcoming").slice().reverse();
  const render = (a: Appt) => {
    const days = daysUntil(a.date);
    const soon = a.status === "upcoming" && days !== null && days >= 0 && days <= 3;
    return (
      <li key={a.id} className="rounded-2xl bg-[var(--surface)] px-4 py-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-lg font-bold">{fmtDate(a.date)}{a.time ? ` ${a.time}` : ""}</p>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              {[a.hospital, a.department, a.doctor].filter(Boolean).join(" · ") || "未填医院科室"}
            </p>
            {a.purpose && <p className="mt-1 text-sm">{a.purpose}</p>}
            {a.note && <p className="mt-1 text-sm text-[var(--dim)]">{a.note}</p>}
          </div>
          {a.status === "upcoming" ? (
            <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold ${soon ? "bg-[var(--warn)] text-white" : "bg-[var(--surface2)]"}`}>
              {countdownLabel(days)}
            </span>
          ) : (
            <span className="shrink-0 rounded-full bg-[var(--surface2)] px-3 py-1 text-sm text-[var(--dim)]">
              {a.status === "done" ? "已就诊" : "已取消"}
            </span>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {a.status === "upcoming" && (
            <>
              <button type="button" aria-label={`标记${fmtDate(a.date)}复诊已就诊`} onClick={() => onStatus(a, "done")}
                className="rounded-full bg-[var(--accent)] px-4 py-1.5 text-sm font-semibold text-[var(--on-accent)]">已就诊</button>
              <button type="button" aria-label={`取消${fmtDate(a.date)}复诊`} onClick={() => onStatus(a, "cancelled")}
                className="rounded-full bg-[var(--surface2)] px-3 py-1.5 text-sm">取消预约</button>
            </>
          )}
          {a.status !== "upcoming" && (
            <button type="button" aria-label={`恢复${fmtDate(a.date)}复诊`} onClick={() => onStatus(a, "upcoming")}
              className="rounded-full bg-[var(--surface2)] px-3 py-1.5 text-sm">恢复为待就诊</button>
          )}
          <span className="ml-auto inline-flex items-center">
            <button type="button" aria-label={`编辑${fmtDate(a.date)}复诊`} onClick={() => open({ type: "appt", item: a })}
              className="rounded-full px-3 py-1 text-sm text-[var(--dim)]">编辑</button>
            <DeleteButton label="这次复诊" onDelete={() => onDelete(a.id)} />
          </span>
        </div>
      </li>
    );
  };
  return (
    <div>
      <SectionTitle action={<AddButton label="记复诊" onClick={() => open({ type: "appt" })} />}>复诊预约</SectionTitle>
      {data.appointments.length === 0 ? (
        <Empty text="还没有复诊记录。记下日期、医院科室和医生，总览会显示倒计时。"
          actionLabel="记第一次复诊" onAction={() => open({ type: "appt" })} />
      ) : (
        <>
          {upcoming.length > 0 && <ul className="space-y-3">{upcoming.map(render)}</ul>}
          {upcoming.length === 0 && <p className="text-sm text-[var(--dim)]">暂无待就诊的预约。</p>}
          {past.length > 0 && (
            <>
              <SectionTitle>往期</SectionTitle>
              <ul className="space-y-3 opacity-80">{past.map(render)}</ul>
            </>
          )}
        </>
      )}
    </div>
  );
}

const PRIORITY_LABEL: Record<Question["priority"], string> = { high: "重要", normal: "一般", low: "顺便问" };

function Questions({ data, open, onToggle, onDelete }: {
  data: Data; open: (m: Modal) => void;
  onToggle: (q: Question) => void; onDelete: (id: number) => void;
}) {
  const [quick, setQuick] = useState("");
  const queryClient = useQueryClient();
  const add = useMutation({
    mutationFn: (text: string) => api.saveQuestion({ text, priority: "normal", asked: false, answer: "" }),
    onSuccess: () => { setQuick(""); queryClient.invalidateQueries({ queryKey: ["all"] }); },
  });
  const unasked = data.questions.filter((q) => !q.asked)
    .sort((a, b) => ({ high: 0, normal: 1, low: 2 }[a.priority] - { high: 0, normal: 1, low: 2 }[b.priority]));
  const asked = data.questions.filter((q) => q.asked);
  const render = (q: Question) => (
    <li key={q.id} className="rounded-2xl bg-[var(--surface)] px-4 py-3">
      <div className="flex items-start gap-3">
        <input type="checkbox" checked={q.asked} aria-label={`标记已问：${q.text}`}
          onChange={() => onToggle(q)} className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent)]" />
        <div className="min-w-0 flex-1">
          <p className={`text-base ${q.asked ? "text-[var(--dim)] line-through" : ""}`}>{q.text}</p>
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            {PRIORITY_LABEL[q.priority]}{q.asked ? " · 已问" : ""}
          </p>
          {q.answer && (
            <p className="mt-2 rounded-xl bg-[var(--surface2)] px-3 py-2 text-sm">
              <span className="font-semibold">医生说：</span>{q.answer}
            </p>
          )}
        </div>
        <span className="inline-flex shrink-0 items-center">
          <button type="button" aria-label={`编辑问题：${q.text}`} onClick={() => open({ type: "question", item: q })}
            className="rounded-full px-2 py-1 text-sm text-[var(--dim)]">编辑</button>
          <DeleteButton label="这个问题" onDelete={() => onDelete(q.id)} />
        </span>
      </div>
    </li>
  );
  return (
    <div>
      <SectionTitle action={<AddButton label="记问题" onClick={() => open({ type: "question" })} />}>
        问医生清单
      </SectionTitle>
      <form
        onSubmit={(e) => { e.preventDefault(); if (quick.trim()) add.mutate(quick.trim()); }}
        className="mb-4 flex gap-2">
        <input {...FIELDS.saveQuestion.text} aria-label="快速记一个问题" value={quick} onChange={(e) => setQuick(e.target.value)}
          placeholder="想到什么先记下来，如：药能减量吗？" className={inputCls} />
        <button type="submit" disabled={!quick.trim() || add.isPending}
          className="shrink-0 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-40">
          记下
        </button>
      </form>
      {data.questions.length === 0 ? (
        <Empty text="复诊时间短，把问题提前列好，重要的标「重要」，问完勾掉并记下医生答复。"
          actionLabel="记第一个问题" onAction={() => open({ type: "question" })} />
      ) : (
        <>
          {unasked.length > 0
            ? <ul className="space-y-3">{unasked.map(render)}</ul>
            : <p className="text-sm text-[var(--dim)]">待问的问题都问完了。</p>}
          {asked.length > 0 && (
            <>
              <SectionTitle>已问过</SectionTitle>
              <ul className="space-y-3">{asked.map(render)}</ul>
            </>
          )}
        </>
      )}
    </div>
  );
}

const METRIC_PRESETS: { kind: string; unit: string; dual?: boolean }[] = [
  { kind: "血压", unit: "mmHg", dual: true },
  { kind: "空腹血糖", unit: "mmol/L" },
  { kind: "餐后血糖", unit: "mmol/L" },
  { kind: "体重", unit: "kg" },
  { kind: "心率", unit: "次/分" },
  { kind: "体温", unit: "℃" },
  { kind: "血氧", unit: "%" },
  { kind: "尿酸", unit: "μmol/L" },
];

function Metrics({ data, open, onDelete }: {
  data: Data; open: (m: Modal) => void; onDelete: (id: number) => void;
}) {
  const kinds = useMemo(() => [...new Set(data.metrics.map((m) => m.kind))], [data.metrics]);
  const [selected, setSelected] = useState<string>("");
  const kind = kinds.includes(selected) ? selected : (kinds[0] ?? "");
  const rows = data.metrics.filter((m) => m.kind === kind);
  const chartData = rows.map((m) => ({
    date: m.date.slice(5), value: m.value, value2: m.value2 ?? undefined,
  }));
  const hasDual = rows.some((m) => m.value2 !== null);
  const latest = rows[rows.length - 1];
  const prev = rows[rows.length - 2];
  const delta = latest && prev ? Math.round((latest.value - prev.value) * 100) / 100 : null;

  return (
    <div>
      <SectionTitle action={<AddButton label="记指标" onClick={() => open({ type: "metric" })} />}>
        指标趋势
      </SectionTitle>
      {data.metrics.length === 0 ? (
        <Empty text="记录血压、血糖、体重等指标，这里会画出趋势线，复诊时直接给医生看走势。"
          actionLabel="记第一条指标" onAction={() => open({ type: "metric" })} />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="选择指标">
            {kinds.map((k) => (
              <button key={k} type="button" aria-label={`查看${k}趋势`} aria-pressed={k === kind}
                onClick={() => setSelected(k)}
                className={`rounded-full px-4 py-1.5 text-sm ${k === kind
                  ? "bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
                  : "bg-[var(--surface)] text-[var(--dim)]"}`}>
                {k}
              </button>
            ))}
          </div>

          {latest && (
            <div className="rounded-2xl bg-[var(--surface)] px-4 py-4">
              <p className="text-sm text-[var(--dim)]">
                {kind} · 最近一次 {fmtDate(latest.date)}
                {delta !== null && delta !== 0 && (
                  <span> · 较上次 {delta > 0 ? `↑ ${num(delta)}` : `↓ ${num(-delta)}`}</span>
                )}
                {delta === 0 && <span> · 与上次持平</span>}
              </p>
              <p className="mt-1 text-4xl font-bold">
                {num(latest.value)}{latest.value2 !== null ? `/${num(latest.value2)}` : ""}
                <span className="ml-1 text-base font-normal text-[var(--dim)]">{latest.unit}</span>
              </p>
              {rows.length >= 2 ? (
                <div className="mt-3 h-48" aria-label={`${kind}趋势图`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="date" tick={{ fontSize: 12, fill: "var(--dim)" }} />
                      <YAxis domain={["auto", "auto"]} tick={{ fontSize: 12, fill: "var(--dim)" }} />
                      <Tooltip
                        contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, color: "var(--text)" }}
                        formatter={(v: number, name: string) => [v, name === "value" ? (hasDual ? "收缩压" : kind) : "舒张压"]}
                      />
                      <Line type="monotone" dataKey="value" stroke="var(--accent)" strokeWidth={2.5} dot={{ r: 3 }} />
                      {hasDual && (
                        <Line type="monotone" dataKey="value2" stroke="var(--warn)" strokeWidth={2.5} dot={{ r: 3 }} />
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="mt-2 text-sm text-[var(--dim)]">再记一条就能看到趋势线了。</p>
              )}
            </div>
          )}

          <SectionTitle>{kind}记录</SectionTitle>
          <ul className="space-y-2">
            {rows.slice().reverse().map((m) => (
              <li key={m.id} className="flex items-center gap-3 rounded-2xl bg-[var(--surface)] px-4 py-3">
                <div className="flex-1">
                  <p className="font-semibold">
                    {num(m.value)}{m.value2 !== null ? `/${num(m.value2)}` : ""} {m.unit}
                  </p>
                  <p className="text-xs text-[var(--dim)]">{fmtDate(m.date)}{m.note ? ` · ${m.note}` : ""}</p>
                </div>
                <button type="button" aria-label={`编辑${fmtDate(m.date)}的${m.kind}`}
                  onClick={() => open({ type: "metric", item: m })}
                  className="rounded-full px-2 py-1 text-sm text-[var(--dim)]">编辑</button>
                <DeleteButton label="这条记录" onDelete={() => onDelete(m.id)} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Records({ data, open, onDelete }: {
  data: Data; open: (m: Modal) => void; onDelete: (kind: string, id: number) => void;
}) {
  return (
    <div>
      <SectionTitle action={<AddButton label="记过敏" onClick={() => open({ type: "allergy" })} />}>
        过敏记录
      </SectionTitle>
      {data.allergies.length === 0 ? (
        <Empty text="把药物、食物等过敏原和反应记下来，就诊、开药、做检查前都能快速确认。"
          actionLabel="记第一条过敏" onAction={() => open({ type: "allergy" })} />
      ) : (
        <ul className="space-y-3">
          {data.allergies.map((a) => (
            <li key={a.id} className="rounded-2xl bg-[var(--surface)] px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-bold">{a.allergen}
                    <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${
                      a.severity === "重" ? "bg-[var(--danger)] text-white"
                      : a.severity === "中" ? "bg-[var(--warn)] text-white"
                      : "bg-[var(--surface2)] text-[var(--dim)]"}`}>
                      {a.severity}度
                    </span>
                  </p>
                  {a.reaction && <p className="mt-0.5 text-sm">反应：{a.reaction}</p>}
                  {a.note && <p className="mt-0.5 text-sm text-[var(--dim)]">{a.note}</p>}
                </div>
                <span className="inline-flex shrink-0 items-center">
                  <button type="button" aria-label={`编辑过敏：${a.allergen}`} onClick={() => open({ type: "allergy", item: a })}
                    className="rounded-full px-2 py-1 text-sm text-[var(--dim)]">编辑</button>
                  <DeleteButton label="这条过敏记录" onDelete={() => onDelete("allergy", a.id)} />
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}

      <SectionTitle action={<AddButton label="记疫苗" onClick={() => open({ type: "vaccine" })} />}>
        疫苗接种
      </SectionTitle>
      {data.vaccines.length === 0 ? (
        <Empty text="记录流感、乙肝、HPV 等疫苗的接种日期和下次时间，临近时总览会提醒。"
          actionLabel="记第一针疫苗" onAction={() => open({ type: "vaccine" })} />
      ) : (
        <ul className="space-y-3">
          {data.vaccines.map((v) => {
            const days = v.nextDate ? daysUntil(v.nextDate) : null;
            const due = days !== null && days <= 30;
            return (
              <li key={v.id} className="rounded-2xl bg-[var(--surface)] px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-lg font-bold">{v.name}
                      {v.dose && <span className="ml-2 text-sm font-normal text-[var(--dim)]">{v.dose}</span>}
                    </p>
                    <p className="mt-0.5 text-sm text-[var(--dim)]">
                      {v.date ? `已接种 ${fmtDate(v.date)}` : "未填接种日期"}
                      {v.nextDate ? ` · 下次 ${fmtDate(v.nextDate)}` : ""}
                    </p>
                    {due && (
                      <p className={`mt-1 text-sm font-semibold ${(days ?? 0) < 0 ? "text-[var(--danger)]" : "text-[var(--warn)]"}`}>
                        {(days ?? 0) < 0 ? `已逾期 ${-(days ?? 0)} 天，尽快预约` : `下次接种${countdownLabel(days)}`}
                      </p>
                    )}
                    {v.note && <p className="mt-0.5 text-sm text-[var(--dim)]">{v.note}</p>}
                  </div>
                  <span className="inline-flex shrink-0 items-center">
                    <button type="button" aria-label={`编辑疫苗：${v.name}`} onClick={() => open({ type: "vaccine", item: v })}
                      className="rounded-full px-2 py-1 text-sm text-[var(--dim)]">编辑</button>
                    <DeleteButton label="这条疫苗记录" onDelete={() => onDelete("vaccine", v.id)} />
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function FormShell({ error, saving, onSubmit, children }: {
  error: string; saving: boolean; onSubmit: () => void; children: ReactNode;
}) {
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }} className="space-y-4">
      {children}
      {error && <p role="alert" className="text-sm font-semibold text-[var(--danger)]">{error}</p>}
      <button type="submit" disabled={saving}
        className="w-full rounded-full bg-[var(--accent)] py-3 text-base font-bold text-[var(--on-accent)] disabled:opacity-50">
        {saving ? "保存中…" : "保存"}
      </button>
    </form>
  );
}

function ModalForm({ modal, onDone }: { modal: NonNullable<Modal>; onDone: () => void }) {
  if (modal.type === "med") return <MedForm item={modal.item} onDone={onDone} />;
  if (modal.type === "appt") return <ApptForm item={modal.item} onDone={onDone} />;
  if (modal.type === "question") return <QuestionForm item={modal.item} onDone={onDone} />;
  if (modal.type === "metric") return <MetricForm item={modal.item} onDone={onDone} />;
  if (modal.type === "allergy") return <AllergyForm item={modal.item} onDone={onDone} />;
  return <VaccineForm item={modal.item} onDone={onDone} />;
}

function useSave<T>(fn: (args: T) => Promise<unknown>, onDone: () => void) {
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: fn,
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "保存失败，请重试"),
  });
  return { error, setError, saving: mutation.isPending, save: (args: T) => mutation.mutate(args) };
}

function MedForm({ item, onDone }: { item?: Med; onDone: () => void }) {
  const [name, setName] = useState(item?.name ?? "");
  const [spec, setSpec] = useState(item?.spec ?? "");
  const [dosage, setDosage] = useState(item?.dosage ?? "");
  const [perDay, setPerDay] = useState(String(item?.perDay ?? 1));
  const [stock, setStock] = useState(String(item?.stock ?? ""));
  const [unit, setUnit] = useState(item?.unit ?? "片");
  const [warnDays, setWarnDays] = useState(String(item?.warnDays ?? 7));
  const [note, setNote] = useState(item?.note ?? "");
  const { error, setError, saving, save } = useSave(
    (args: Parameters<typeof api.saveMedication>[0]) => api.saveMedication(args), onDone);
  const days = Number(perDay) > 0 && stock !== "" ? Math.floor(Number(stock) / Number(perDay)) : null;
  return (
    <FormShell error={error} saving={saving} onSubmit={() => {
      if (!name.trim()) { setError("请填药名"); return; }
      save({
        id: item?.id, name: name.trim(), spec: spec.trim(), dosage: dosage.trim(),
        perDay: Number(perDay) || 0, stock: Number(stock) || 0, unit: unit.trim() || "片",
        warnDays: Math.round(Number(warnDays) || 7), note: note.trim(),
      });
    }}>
      <Field label="药名 *"><input {...FIELDS.saveMedication.name} aria-label="药名" value={name} onChange={(e) => setName(e.target.value)} placeholder="如：氨氯地平" className={inputCls} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="规格"><input {...FIELDS.saveMedication.spec} aria-label="规格" value={spec} onChange={(e) => setSpec(e.target.value)} placeholder="如：5mg×30片" className={inputCls} /></Field>
        <Field label="用法"><input {...FIELDS.saveMedication.dosage} aria-label="用法" value={dosage} onChange={(e) => setDosage(e.target.value)} placeholder="如：早饭后1片" className={inputCls} /></Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="每日用量"><input {...FIELDS.saveMedication.perDay} aria-label="每日用量" type="number" inputMode="decimal" value={perDay} onChange={(e) => setPerDay(e.target.value)} className={inputCls} /></Field>
        <Field label="当前余量"><input {...FIELDS.saveMedication.stock} aria-label="当前余量" type="number" inputMode="decimal" value={stock} onChange={(e) => setStock(e.target.value)} placeholder="0" className={inputCls} /></Field>
        <Field label="单位"><input {...FIELDS.saveMedication.unit} aria-label="单位" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="片" className={inputCls} /></Field>
      </div>
      {days !== null && <p className="text-sm text-[var(--dim)]">按这个用量，还够吃约 <span className="font-bold text-[var(--text)]">{days} 天</span>。</p>}
      <Field label="余量提醒（还够几天时提醒）">
        <input {...FIELDS.saveMedication.warnDays} aria-label="余量提醒天数" type="number" inputMode="numeric" value={warnDays} onChange={(e) => setWarnDays(e.target.value)} className={inputCls} />
      </Field>
      <Field label="备注"><input {...FIELDS.saveMedication.note} aria-label="备注" value={note} onChange={(e) => setNote(e.target.value)} placeholder="如：饭后吃，忌葡萄柚" className={inputCls} /></Field>
    </FormShell>
  );
}

function ApptForm({ item, onDone }: { item?: Appt; onDone: () => void }) {
  const [date, setDate] = useState(item?.date ?? todayStr());
  const [time, setTime] = useState(item?.time ?? "");
  const [hospital, setHospital] = useState(item?.hospital ?? "");
  const [department, setDepartment] = useState(item?.department ?? "");
  const [doctor, setDoctor] = useState(item?.doctor ?? "");
  const [purpose, setPurpose] = useState(item?.purpose ?? "");
  const [note, setNote] = useState(item?.note ?? "");
  const { error, setError, saving, save } = useSave(
    (args: Parameters<typeof api.saveAppointment>[0]) => api.saveAppointment(args), onDone);
  return (
    <FormShell error={error} saving={saving} onSubmit={() => {
      if (!date) { setError("请选择日期"); return; }
      save({
        id: item?.id, date, time, hospital: hospital.trim(), department: department.trim(),
        doctor: doctor.trim(), purpose: purpose.trim(), status: item?.status ?? "upcoming", note: note.trim(),
      });
    }}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="日期 *"><input {...FIELDS.saveAppointment.date} aria-label="复诊日期" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
        <Field label="时间"><input {...FIELDS.saveAppointment.time} aria-label="复诊时间" type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inputCls} /></Field>
      </div>
      <Field label="医院"><input {...FIELDS.saveAppointment.hospital} aria-label="医院" value={hospital} onChange={(e) => setHospital(e.target.value)} placeholder="如：市第一人民医院" className={inputCls} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="科室"><input {...FIELDS.saveAppointment.department} aria-label="科室" value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="如：心内科" className={inputCls} /></Field>
        <Field label="医生"><input {...FIELDS.saveAppointment.doctor} aria-label="医生" value={doctor} onChange={(e) => setDoctor(e.target.value)} placeholder="如：王医生" className={inputCls} /></Field>
      </div>
      <Field label="这次去做什么"><input {...FIELDS.saveAppointment.purpose} aria-label="就诊目的" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="如：复查血压，开一个月药" className={inputCls} /></Field>
      <Field label="备注（带什么、要空腹吗）"><textarea {...FIELDS.saveAppointment.note} aria-label="备注" value={note} onChange={(e) => setNote(e.target.value)} placeholder="如：带医保卡和上次化验单，需空腹抽血" className={inputCls} rows={3} /></Field>
    </FormShell>
  );
}

function QuestionForm({ item, onDone }: { item?: Question; onDone: () => void }) {
  const [text, setText] = useState(item?.text ?? "");
  const [priority, setPriority] = useState<Question["priority"]>(item?.priority ?? "normal");
  const [asked, setAsked] = useState(item?.asked ?? false);
  const [answer, setAnswer] = useState(item?.answer ?? "");
  const { error, setError, saving, save } = useSave(
    (args: Parameters<typeof api.saveQuestion>[0]) => api.saveQuestion(args), onDone);
  return (
    <FormShell error={error} saving={saving} onSubmit={() => {
      if (!text.trim()) { setError("请写下问题"); return; }
      save({ id: item?.id, text: text.trim(), priority, asked, answer: answer.trim() });
    }}>
      <Field label="问题 *"><textarea {...FIELDS.saveQuestion.text} aria-label="问题" value={text} onChange={(e) => setText(e.target.value)} placeholder="如：最近晨起头晕，和降压药有关吗？" className={inputCls} rows={3} /></Field>
      <Field label="重要程度">
        <div className="flex gap-2" role="group" aria-label="重要程度">
          {(Object.keys(PRIORITY_LABEL) as Question["priority"][]).map((p) => (
            <button key={p} type="button" aria-label={PRIORITY_LABEL[p]} aria-pressed={priority === p}
              onClick={() => setPriority(p)}
              className={`rounded-full px-4 py-1.5 text-sm ${priority === p
                ? "bg-[var(--accent)] font-semibold text-[var(--on-accent)]" : "bg-[var(--surface)] text-[var(--dim)]"}`}>
              {PRIORITY_LABEL[p]}
            </button>
          ))}
        </div>
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={asked} onChange={(e) => setAsked(e.target.checked)}
          aria-label="已经问过" className="h-5 w-5 accent-[var(--accent)]" />
        已经问过
      </label>
      <Field label="医生答复"><textarea {...FIELDS.saveQuestion.answer} aria-label="医生答复" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="问完把医生的话记在这里" className={inputCls} rows={3} /></Field>
    </FormShell>
  );
}

function MetricForm({ item, onDone }: { item?: Metric; onDone: () => void }) {
  const [kind, setKind] = useState(item?.kind ?? "血压");
  const [customKind, setCustomKind] = useState(
    item && !METRIC_PRESETS.some((p) => p.kind === item.kind) ? item.kind : "");
  const [value, setValue] = useState(item ? String(item.value) : "");
  const [value2, setValue2] = useState(item?.value2 !== null && item?.value2 !== undefined ? String(item.value2) : "");
  const [unit, setUnit] = useState(item?.unit ?? "mmHg");
  const [date, setDate] = useState(item?.date ?? todayStr());
  const [note, setNote] = useState(item?.note ?? "");
  const { error, setError, saving, save } = useSave(
    (args: Parameters<typeof api.saveMetric>[0]) => api.saveMetric(args), onDone);
  const isCustom = kind === "自定义";
  const dual = kind === "血压";
  return (
    <FormShell error={error} saving={saving} onSubmit={() => {
      const finalKind = isCustom ? customKind.trim() : kind;
      if (!finalKind) { setError("请填指标名"); return; }
      if (value === "" || Number.isNaN(Number(value))) { setError("请填数值"); return; }
      if (!date) { setError("请选择日期"); return; }
      save({
        id: item?.id, kind: finalKind, value: Number(value),
        value2: dual && value2 !== "" ? Number(value2) : null,
        unit: unit.trim(), date, note: note.trim(),
      });
    }}>
      <Field label="指标">
        <div className="flex flex-wrap gap-2" role="group" aria-label="指标类型">
          {[...METRIC_PRESETS.map((p) => p.kind), "自定义"].map((k) => (
            <button key={k} type="button" aria-label={`指标${k}`} aria-pressed={kind === k}
              onClick={() => {
                setKind(k);
                const preset = METRIC_PRESETS.find((p) => p.kind === k);
                if (preset) setUnit(preset.unit);
              }}
              className={`rounded-full px-3 py-1.5 text-sm ${kind === k
                ? "bg-[var(--accent)] font-semibold text-[var(--on-accent)]" : "bg-[var(--surface)] text-[var(--dim)]"}`}>
              {k}
            </button>
          ))}
        </div>
      </Field>
      {isCustom && (
        <Field label="指标名 *"><input {...FIELDS.saveMetric.kind} aria-label="自定义指标名" value={customKind} onChange={(e) => setCustomKind(e.target.value)} placeholder="如：糖化血红蛋白" className={inputCls} /></Field>
      )}
      <div className={`grid gap-3 ${dual ? "grid-cols-3" : "grid-cols-2"}`}>
        <Field label={dual ? "收缩压 *" : "数值 *"}>
          <input {...FIELDS.saveMetric.value} aria-label={dual ? "收缩压" : "数值"} type="number" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} className={inputCls} />
        </Field>
        {dual && (
          <Field label="舒张压">
            <input {...FIELDS.saveMetric.value2} aria-label="舒张压" type="number" inputMode="decimal" value={value2} onChange={(e) => setValue2(e.target.value)} className={inputCls} />
          </Field>
        )}
        <Field label="单位"><input {...FIELDS.saveMetric.unit} aria-label="单位" value={unit} onChange={(e) => setUnit(e.target.value)} className={inputCls} /></Field>
      </div>
      <Field label="日期 *"><input {...FIELDS.saveMetric.date} aria-label="测量日期" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
      <Field label="备注"><input {...FIELDS.saveMetric.note} aria-label="备注" value={note} onChange={(e) => setNote(e.target.value)} placeholder="如：晨起空腹测" className={inputCls} /></Field>
    </FormShell>
  );
}

function AllergyForm({ item, onDone }: { item?: Allergy; onDone: () => void }) {
  const [allergen, setAllergen] = useState(item?.allergen ?? "");
  const [reaction, setReaction] = useState(item?.reaction ?? "");
  const [severity, setSeverity] = useState(item?.severity ?? "轻");
  const [note, setNote] = useState(item?.note ?? "");
  const { error, setError, saving, save } = useSave(
    (args: Parameters<typeof api.saveAllergy>[0]) => api.saveAllergy(args), onDone);
  return (
    <FormShell error={error} saving={saving} onSubmit={() => {
      if (!allergen.trim()) { setError("请填过敏原"); return; }
      save({ id: item?.id, allergen: allergen.trim(), reaction: reaction.trim(), severity, note: note.trim() });
    }}>
      <Field label="过敏原 *"><input {...FIELDS.saveAllergy.allergen} aria-label="过敏原" value={allergen} onChange={(e) => setAllergen(e.target.value)} placeholder="如：青霉素 / 花生 / 海鲜" className={inputCls} /></Field>
      <Field label="反应"><input {...FIELDS.saveAllergy.reaction} aria-label="过敏反应" value={reaction} onChange={(e) => setReaction(e.target.value)} placeholder="如：全身起疹、呼吸困难" className={inputCls} /></Field>
      <Field label="严重程度">
        <div className="flex gap-2" role="group" aria-label="严重程度">
          {["轻", "中", "重"].map((s) => (
            <button key={s} type="button" aria-label={`${s}度`} aria-pressed={severity === s}
              onClick={() => setSeverity(s)}
              className={`rounded-full px-5 py-1.5 text-sm ${severity === s
                ? s === "重" ? "bg-[var(--danger)] font-semibold text-white" : "bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
                : "bg-[var(--surface)] text-[var(--dim)]"}`}>
              {s}度
            </button>
          ))}
        </div>
      </Field>
      <Field label="备注"><input {...FIELDS.saveAllergy.note} aria-label="备注" value={note} onChange={(e) => setNote(e.target.value)} placeholder="如：2024年住院时发现" className={inputCls} /></Field>
    </FormShell>
  );
}

function VaccineForm({ item, onDone }: { item?: Vaccine; onDone: () => void }) {
  const [name, setName] = useState(item?.name ?? "");
  const [date, setDate] = useState(item?.date ?? "");
  const [nextDate, setNextDate] = useState(item?.nextDate ?? "");
  const [dose, setDose] = useState(item?.dose ?? "");
  const [note, setNote] = useState(item?.note ?? "");
  const { error, setError, saving, save } = useSave(
    (args: Parameters<typeof api.saveVaccine>[0]) => api.saveVaccine(args), onDone);
  return (
    <FormShell error={error} saving={saving} onSubmit={() => {
      if (!name.trim()) { setError("请填疫苗名"); return; }
      save({ id: item?.id, name: name.trim(), date, nextDate, dose: dose.trim(), note: note.trim() });
    }}>
      <Field label="疫苗名 *"><input {...FIELDS.saveVaccine.name} aria-label="疫苗名" value={name} onChange={(e) => setName(e.target.value)} placeholder="如：流感疫苗 / 乙肝疫苗 / HPV" className={inputCls} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="已接种日期"><input {...FIELDS.saveVaccine.date} aria-label="接种日期" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
        <Field label="下次接种日期"><input {...FIELDS.saveVaccine.nextDate} aria-label="下次接种日期" type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} className={inputCls} /></Field>
      </div>
      <Field label="剂次"><input {...FIELDS.saveVaccine.dose} aria-label="剂次" value={dose} onChange={(e) => setDose(e.target.value)} placeholder="如：第2针 / 加强针" className={inputCls} /></Field>
      <Field label="备注"><input {...FIELDS.saveVaccine.note} aria-label="备注" value={note} onChange={(e) => setNote(e.target.value)} placeholder="如：在社区医院接种" className={inputCls} /></Field>
    </FormShell>
  );
}
