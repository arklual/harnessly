import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { useEfficiency } from '@/hooks/use-efficiency';
import type { IEffListedSkill, IEffSkillInventory, TEffScope } from '@/types/efficiency';
import { compact, n0, pct, shortDay } from '@/components/agents/efficiency/format';
import { Card, Chip, Empty, Skeleton } from '@/components/agents/efficiency/primitives';
import Gate from '@/components/agents/efficiency/gate';

const OWN = 'свои и встроенные';

type TVerdict = 'off' | 'trim' | 'hidden' | 'works' | 'gone';

const VERDICT: Record<TVerdict, { label: string; tone: 'bad' | 'warn' | 'ok'; hint: string; order: number }> =
  {
    off: { label: 'выключить', tone: 'bad', hint: 'ни один скилл не загружался за 30 дней', order: 0 },
    trim: { label: 'почистить', tone: 'warn', hint: 'большая часть скиллов не нужна', order: 1 },
    hidden: {
      label: 'описание не доходит',
      tone: 'warn',
      hint: 'в листинге у скиллов нет описания — модель не знает, когда их звать',
      order: 2,
    },
    works: { label: 'работает', tone: 'ok', hint: 'скиллы загружаются', order: 3 },
    gone: { label: 'уже выключен', tone: 'ok', hint: 'в последние дни сессии его не видят', order: 4 },
  };

interface IPluginRow {
  plugin: string;
  skills: IEffListedSkill[];
  used: number;
  loads: number;
  chars: number;
  described: number;
  verdict: TVerdict;
  lastShown: string;
}

/** A plugin no session has been shown for this many days is treated as switched off. */
const GONE_DAYS = 3;

/** Listing characters are roughly a quarter of a token each. */
const tokensOf = (chars: number) => chars / 4;

const groupByPlugin = (inv: IEffSkillInventory): IPluginRow[] => {
  const latest = inv.skills.reduce((m, s) => (s.lastShownDay > m ? s.lastShownDay : m), '');
  const cutoff = latest
    ? new Date(Date.parse(latest) - (GONE_DAYS - 1) * 86_400_000).toISOString().slice(0, 10)
    : '';
  const map = new Map<string, IEffListedSkill[]>();
  for (const s of inv.skills) map.set(s.plugin ?? OWN, [...(map.get(s.plugin ?? OWN) ?? []), s]);
  return [...map.entries()]
    .map(([plugin, skills]) => {
      const used = skills.filter((s) => s.loads > 0).length;
      const described = skills.reduce((t, s) => t + s.descriptionShare, 0) / skills.length;
      const lastShown = skills.reduce((m, s) => (s.lastShownDay > m ? s.lastShownDay : m), '');
      let verdict: TVerdict = 'works';
      if (lastShown < cutoff) verdict = 'gone';
      else if (used === 0) verdict = plugin.startsWith('hl-') ? 'hidden' : 'off';
      else if (used / skills.length < 0.3 && skills.length >= 4) verdict = 'trim';
      else if (described < 0.5) verdict = 'hidden';
      return {
        plugin,
        skills,
        used,
        loads: skills.reduce((t, s) => t + s.loads, 0),
        chars: skills.reduce((t, s) => t + s.avgListingChars, 0),
        described,
        verdict,
        lastShown,
      };
    })
    .sort((a, b) => VERDICT[a.verdict].order - VERDICT[b.verdict].order || b.chars - a.chars);
};

const SkillRows = ({ skills }: { skills: IEffListedSkill[] }) => (
  <tr>
    <td colSpan={6} className="p-0">
      <div className="ts-table-wrap">
        <table className="ts-table">
          <thead>
            <tr>
              <th>Скилл</th>
              <th className="ts-num">Показан в сессиях</th>
              <th className="ts-num">Загружен</th>
              <th>Последний раз</th>
              <th className="ts-num">Описание</th>
            </tr>
          </thead>
          <tbody>
            {skills.map((s) => (
              <tr key={s.skill}>
                <td className="font-mono text-[12px]">{s.skill}</td>
                <td className="ts-num">{n0(s.sessionsShown)}</td>
                <td className="ts-num">
                  {s.loads ? n0(s.loads) : <span className="text-(--t-status-danger)">ни разу</span>}
                </td>
                <td>{s.lastLoadedDay ? shortDay(s.lastLoadedDay) : '—'}</td>
                <td className="ts-num">{pct(s.descriptionShare)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </td>
  </tr>
);

const Body = ({ inv }: { inv: IEffSkillInventory }) => {
  const rows = useMemo(() => groupByPlugin(inv), [inv]);
  const [open, setOpen] = useState<string | null>(null);
  const off = rows.filter((r) => r.verdict === 'off' && r.plugin !== OWN);
  const offTokens = tokensOf(off.reduce((t, r) => t + r.chars, 0));
  const never = inv.totals.listed - inv.totals.loaded;
  const gone = rows.filter((r) => r.verdict === 'gone');
  const latest = inv.skills.reduce((m, sk) => (sk.lastShownDay > m ? sk.lastShownDay : m), '');
  if (inv.totals.listed === 0)
    return <Empty text="Листингов скиллов за период нет: сканер ещё не прошёл историю" />;
  const copy = async () => {
    const text = off.map((r) => r.plugin).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Список плагинов скопирован');
    } catch {
      toast.error('Не удалось скопировать — выделите список вручную');
    }
  };
  return (
    <>
      <section className="ts-panel mb-4">
        <p className="text-[15px] leading-relaxed">
          За 30 дней агент видел в листинге <b className="tabular-nums">{n0(inv.totals.listed)}</b> скиллов,
          загружал — <b className="tabular-nums">{n0(inv.totals.loaded)}</b> (
          {pct(inv.totals.listed ? inv.totals.loaded / inv.totals.listed : null, 1)}).{' '}
          <b className="tabular-nums">{n0(never)}</b> не загружались ни разу; их строки — около{' '}
          <b className="tabular-nums">{compact(tokensOf(inv.totals.neverLoadedCharsPerSession))}</b> токенов в
          старте каждой сессии.
        </p>
        <p className="mt-1.5 text-[13px] text-(--t-text-secondary)">
          Сессии людей (Remote Control и вкладки), {n0(inv.totals.sessions)} за период. Загрузка — вызов
          скилла агентом; скилл, который только лежит в листинге, работы не делает, но занимает контекст.
        </p>
      </section>

      <Card
        title={`Что выключить: ${off.length} ${off.length === 1 ? 'плагин' : 'плагинов'}`}
        sub={`${off.length ? `Ещё приходят в сессии, но ни один их скилл не загружался за 30 дней. Вместе — около ${compact(offTokens)} токенов в листинге каждой сессии. Выключить — в ~/.claude/settings.json, enabledPlugins; плагин может приносить ещё хуки или MCP — проверьте, что они не нужны. Командные hl-* сюда не попадают: они держат хуки.` : 'Неиспользуемых плагинов, которые ещё приходят в сессии, нет.'}${gone.length ? ` Уже выключены: ${gone.length} — сессии последних ${GONE_DAYS} дней их не видят.` : ''} Состав — по сессиям до ${latest ? shortDay(latest) : '—'}: что выключено позже, уйдёт из списка с первой новой сессией.`}
        actions={
          off.length ? (
            <button
              type="button"
              className="ts-btn inline-flex items-center gap-1.5"
              onClick={() => void copy()}
            >
              <Copy className="size-3.5" aria-hidden="true" />
              Скопировать список
            </button>
          ) : undefined
        }
      >
        {off.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {off.map((r) => (
              <li key={r.plugin}>
                <Chip tone="bad">
                  {r.plugin} · {n0(r.skills.length)} · {compact(tokensOf(r.chars))}
                </Chip>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        title="Все плагины"
        sub="Строка раскрывает скиллы плагина: где показан, сколько раз загружен и когда последний раз. Токены — сколько строки плагина занимают в листинге одной сессии."
      >
        <div className="ts-table-wrap">
          <table className="ts-table">
            <thead>
              <tr>
                <th>Плагин</th>
                <th className="ts-num">Скиллов</th>
                <th className="ts-num">Используются</th>
                <th className="ts-num">Загрузок</th>
                <th className="ts-num">Токенов в листинге</th>
                <th>Вердикт</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isOpen = open === r.plugin;
                return [
                  <tr
                    key={r.plugin}
                    className="cursor-pointer"
                    tabIndex={0}
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : r.plugin)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setOpen(isOpen ? null : r.plugin);
                    }}
                  >
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        {isOpen ? (
                          <ChevronDown className="size-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="size-3.5" aria-hidden="true" />
                        )}
                        <b>{r.plugin}</b>
                      </span>
                    </td>
                    <td className="ts-num">{n0(r.skills.length)}</td>
                    <td className="ts-num">{n0(r.used)}</td>
                    <td className="ts-num">{n0(r.loads)}</td>
                    <td className="ts-num">{compact(tokensOf(r.chars))}</td>
                    <td title={VERDICT[r.verdict].hint}>
                      <Chip tone={VERDICT[r.verdict].tone}>{VERDICT[r.verdict].label}</Chip>
                    </td>
                  </tr>,
                  isOpen ? <SkillRows key={`${r.plugin}-skills`} skills={r.skills} /> : null,
                ];
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
};

const SkillsTab = ({ scope }: { scope: TEffScope }) => {
  const inventory = useEfficiency<IEffSkillInventory>(`/skills?scope=${scope}&days=30`);
  return (
    <Gate
      resource={inventory}
      skeleton={
        <div className="flex flex-col gap-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-40" />
          <Skeleton className="h-96" />
        </div>
      }
    >
      {(inv) => <Body inv={inv} />}
    </Gate>
  );
};

export default SkillsTab;
