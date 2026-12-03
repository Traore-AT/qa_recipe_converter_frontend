import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { caseLabel, DEFECT_STATUS, SEVERITIES, VERIFICATIONS } from '../../lib/qa';
import type { Sprint, SprintWatch, Verification } from '../../types';

interface Props {
  sprints: Sprint[];
  sprintId: string;
  onSprintChange: (id: string) => void;
  watch?: SprintWatch;
  onOpenDefect: (id: string) => void;
  canManage: boolean;
  onLaunchCampaign: () => void;
}

const CASE_STATUS_VARIANT: Record<string, 'success' | 'error' | 'warning' | 'info' | 'default'> = {
  'Passé': 'success', 'Échoué': 'error', 'Bloqué': 'warning', 'En cours': 'info',
};
const KPI_ORDER: Verification[] = ['regression', 'still_failing', 'blocked', 'pending', 'passed'];

/**
 * Suivi de non-régression d'un sprint : anomalies détectées ailleurs (ou ici) sur les mêmes tickets Jira,
 * cas du sprint qui les vérifient et verdict — régressions constatées en premier.
 */
export function NonRegressionPanel({ sprints, sprintId, onSprintChange, watch, onOpenDefect, canManage, onLaunchCampaign }: Props) {
  if (!sprints.length) {
    return <p className="py-12 text-center text-on-surface-variant">Créez un sprint pour suivre la non-régression des anomalies.</p>;
  }
  const rows = watch?.results ?? [];
  const sprint = sprints.find(s => s.id === sprintId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="text-body-sm">
          <span className="mb-1 block text-label-md text-on-surface-variant">Sprint vérifié</span>
          <select aria-label="Sprint vérifié" value={sprintId} onChange={e => onSprintChange(e.target.value)}
            className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface">
            {sprints.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        {canManage && <Button variant="secondary" onClick={onLaunchCampaign}>🔁 Lancer une campagne de non-régression</Button>}
      </div>
      <p className="text-body-sm text-on-surface-variant">
        Une anomalie appartient à son sprint de détection et aux sprints qui contiennent des cas du même ticket Jira
        (nominal, échec, limite…). Ces cas la vérifient : elle est validée quand tous passent.
      </p>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {KPI_ORDER.map(code => (
          <Card key={code}>
            <div className="text-center">
              <p className="text-headline-md font-bold text-on-surface">{watch?.by_verification[code] ?? 0}</p>
              <Badge variant={VERIFICATIONS[code].variant}>{VERIFICATIONS[code].label}</Badge>
            </div>
          </Card>
        ))}
      </div>

      {rows.map(row => (
        <Card key={row.defect.id} className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={VERIFICATIONS[row.verification].variant}>{row.verification_label}</Badge>
            <button type="button" onClick={() => onOpenDefect(row.defect.id)}
              className="cursor-pointer text-left font-semibold text-on-surface hover:text-primary hover:underline">
              <span className="font-mono">{row.defect.ticket_number}</span> — {row.defect.title}
            </button>
            <Badge variant={SEVERITIES[row.defect.severity].variant}>{SEVERITIES[row.defect.severity].label}</Badge>
            <Badge variant={DEFECT_STATUS[row.defect.status].variant}>{DEFECT_STATUS[row.defect.status].label}</Badge>
          </div>
          <p className="text-body-xs text-on-surface-variant">
            {row.phase_label}
            {row.defect.sprint_name && row.phase !== 'detection' ? ` · détectée dans « ${row.defect.sprint_name} »` : ''}
            {row.jira_keys.length ? ` · tickets ${row.jira_keys.join(', ')}` : ''}
            {row.source_label ? ` · ${row.source_label}` : ''}
          </p>
          {row.cases.length > 0 ? (
            <ul className="flex flex-wrap gap-2" aria-label={`Cas qui vérifient ${row.defect.ticket_number}`}>
              {row.cases.map(c => (
                <li key={c.id} title={c.title} className="flex items-center gap-1 rounded-lg bg-surface-container-low px-2 py-1 text-body-xs">
                  <span className="font-mono font-semibold text-primary">{caseLabel(c.case_number)}</span>
                  <Badge variant={CASE_STATUS_VARIANT[c.status] ?? 'default'}>{c.status}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-body-xs text-on-surface-variant">Aucun cas de ce ticket dans le sprint.</p>
          )}
        </Card>
      ))}
      {watch && rows.length === 0 && (
        <p className="py-12 text-center text-on-surface-variant">
          Aucune anomalie à vérifier dans « {sprint?.name} ».
        </p>
      )}
    </div>
  );
}
