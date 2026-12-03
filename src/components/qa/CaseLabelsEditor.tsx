import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { teamsApi } from '../../api/teams';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { getApiErrorMessage } from '../../lib/errors';
import { CASE_LABELS, caseLabel, DEFECT_STATUS, SEVERITIES } from '../../lib/qa';
import { invalidateProjectScope } from '../../lib/queryKeys';
import type { CaseLabel, CaseLabelKind, CaseLabelResult, Defect, UseCaseAssignment } from '../../types';

interface Props {
  teamSlug: string;
  projectSlug: string;
  assignment: UseCaseAssignment;
  /** Écriture autorisée et sprint non terminé. */
  editable: boolean;
}

/** Chips d'étiquettes d'un cas (carte du Kanban). */
export function CaseLabelChips({ labels }: { labels?: CaseLabel[] }) {
  if (!labels?.length) return null;
  return (
    <div className="mb-2 flex flex-wrap gap-1">
      {labels.map(l => (
        <span key={l.id} title={l.defect ? `${l.defect.ticket_number} — ${l.defect.title}` : CASE_LABELS[l.kind].hint}>
          <Badge variant={CASE_LABELS[l.kind].variant}>
            {CASE_LABELS[l.kind].icon} {l.label}{l.defect ? ` · ${l.defect.ticket_number}` : ''}
          </Badge>
        </span>
      ))}
    </div>
  );
}

function outcomeMessage(result: CaseLabelResult, removed?: CaseLabel): string {
  if (removed) {
    const ticket = removed.defect?.ticket_number;
    if (result.defect_outcome === 'deleted') return `Étiquette retirée : l’anomalie ${ticket}, sur laquelle personne n’avait travaillé, est annulée.`;
    if (result.defect_outcome === 'unlinked') return `Étiquette retirée : le cas n’est plus rattaché à ${ticket}.`;
    if (result.defect_outcome === 'kept') return `Étiquette retirée : l’anomalie ${ticket} est conservée (déjà prise en charge).`;
    return 'Étiquette retirée.';
  }
  const defect = result.label?.defect;
  if (!defect) return `Étiquette « ${result.label?.label} » posée.`;
  return result.defect_created
    ? `Anomalie ${defect.ticket_number} créée : elle figure dans « Suivi des anomalies » et sera vérifiée dans les sprints du même ticket Jira.`
    : `Cas rattaché à l’anomalie ${defect.ticket_number} déjà ouverte : aucun doublon créé.`;
}

/**
 * Étiquettes d'un cas dans son sprint. « Bug » crée l'anomalie du ticket Jira (pré-remplie depuis le cas)
 * ou rattache le cas à celle qui est déjà ouverte ; l'anomalie est ensuite suivie en non-régression.
 */
export function CaseLabelsEditor({ teamSlug, projectSlug, assignment, editable }: Props) {
  const queryClient = useQueryClient();
  const [bugForm, setBugForm] = useState(false);
  const [severity, setSeverity] = useState<Defect['severity']>('major');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const labels = assignment.labels ?? [];
  const present = new Set(labels.map(l => l.kind));
  const openDefect = assignment.defects?.find(d => d.status !== 'resolved' && d.status !== 'closed');
  const sprintId = assignment.sprint!;

  const onDone = (result: CaseLabelResult, removed?: CaseLabel) => {
    setMessage(outcomeMessage(result, removed));
    setBugForm(false);
    setNote('');
    invalidateProjectScope(queryClient, teamSlug, projectSlug);
  };
  const add = useMutation({
    mutationFn: (kind: CaseLabelKind) => teamsApi.addCaseLabel(teamSlug, projectSlug, sprintId, assignment.id,
      kind === 'bug' ? { kind, severity, note: note.trim() } : { kind }),
    onSuccess: result => onDone(result),
  });
  const remove = useMutation({
    mutationFn: (label: CaseLabel) => teamsApi.removeCaseLabel(teamSlug, projectSlug, sprintId, assignment.id, label.id),
    onSuccess: (result, label) => onDone(result, label),
  });
  const error = add.error ?? remove.error;

  return (
    <section aria-labelledby={`labels-${assignment.id}`}>
      <span id={`labels-${assignment.id}`} className="mb-2 block text-label-md font-bold text-on-surface-variant">Étiquettes dans ce sprint</span>
      <div className="flex flex-wrap items-center gap-2">
        {labels.map(l => (
          <span key={l.id} className="inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface-container-low py-0.5 pl-2 pr-1 text-body-sm">
            {CASE_LABELS[l.kind].icon} <span className="font-medium">{l.label}</span>
            {l.defect && (
              <span className="text-on-surface-variant">
                · <span className="font-mono">{l.defect.ticket_number}</span> ({DEFECT_STATUS[l.defect.status].label})
              </span>
            )}
            {editable && (
              <button
                type="button"
                aria-label={`Retirer l’étiquette ${l.label}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(l)}
                className="ml-0.5 h-6 w-6 cursor-pointer rounded-full text-on-surface-variant hover:bg-surface-container-high hover:text-error"
              >
                ✕
              </button>
            )}
          </span>
        ))}
        {!labels.length && <span className="text-body-sm text-on-surface-variant">Aucune étiquette.</span>}
      </div>

      {editable && (
        <div className="mt-2 flex flex-wrap gap-2">
          {(Object.keys(CASE_LABELS) as CaseLabelKind[]).filter(k => !present.has(k)).map(kind => (
            <Button
              key={kind}
              size="sm"
              variant="secondary"
              title={CASE_LABELS[kind].hint}
              loading={add.isPending && add.variables === kind}
              onClick={() => (kind === 'bug' ? setBugForm(v => !v) : add.mutate(kind))}
            >
              + {CASE_LABELS[kind].icon} {CASE_LABELS[kind].label}
            </Button>
          ))}
        </div>
      )}

      {bugForm && editable && (
        <div className="mt-3 space-y-3 rounded-lg border border-error/30 bg-error-container/20 p-3">
          <p className="text-body-sm text-on-surface">
            {openDefect
              ? <>{caseLabel(assignment.case_number)} sera rattaché à l’anomalie ouverte <span className="font-mono">{openDefect.ticket_number}</span>.</>
              : assignment.jira_ticket
                ? <>Une anomalie sera créée pour <span className="font-mono">{assignment.jira_ticket}</span> (ou complétée si une autre variante de ce ticket est déjà étiquetée « Bug »), pré-remplie depuis le cas, puis vérifiée dans les sprints suivants de ce ticket.</>
                : <>Une anomalie sera créée, pré-remplie depuis le cas. Ajoutez un ticket Jira au cas pour qu’elle soit suivie en non-régression dans les autres sprints.</>}
          </p>
          <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
            <label className="text-body-sm">
              <span className="mb-1 block text-label-md text-on-surface-variant">Sévérité</span>
              <select value={severity} onChange={e => setSeverity(e.target.value as Defect['severity'])}
                className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm">
                {Object.entries(SEVERITIES).map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
              </select>
            </label>
            <label className="text-body-sm">
              <span className="mb-1 block text-label-md text-on-surface-variant">Constat (facultatif)</span>
              <input value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder="Ce qui ne fonctionne pas…"
                className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-body-sm" />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setBugForm(false)}>Annuler</Button>
            <Button size="sm" loading={add.isPending} onClick={() => add.mutate('bug')}>
              {openDefect ? '🐞 Étiqueter « Bug »' : '🐞 Étiqueter et créer l’anomalie'}
            </Button>
          </div>
        </div>
      )}

      {message && <p role="status" className="mt-2 text-body-sm text-success">{message}</p>}
      {error && <p role="alert" className="mt-2 text-body-sm text-error">{getApiErrorMessage(error)}</p>}
    </section>
  );
}
