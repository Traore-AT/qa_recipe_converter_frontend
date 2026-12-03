import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CaseLabel, UseCaseAssignment } from '../../types';
import { CaseLabelChips, CaseLabelsEditor } from './CaseLabelsEditor';

const { api } = vi.hoisted(() => ({ api: { addCaseLabel: vi.fn(), removeCaseLabel: vi.fn() } }));
vi.mock('../../api/teams', () => ({ teamsApi: api }));

const bug: CaseLabel = {
  id: 'l1', kind: 'bug', label: 'Bug', note: '', sprint: 's2', created_at: '2026-12-03T10:00:00Z',
  defect: { id: 'd1', ticket_number: 'TKT-9', title: 'Virement accepté', status: 'open', status_label: 'Ouvert', severity: 'major' },
};
const assignment = (over: Partial<UseCaseAssignment> = {}) => ({
  id: 'a1', use_case: 'uc1', case_number: 12, sprint: 's2', jira_ticket: 'QA-7', labels: [], defects: [], ...over,
}) as UseCaseAssignment;

const renderEditor = (a: UseCaseAssignment, editable = true) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <CaseLabelsEditor teamSlug="equipe" projectSlug="portail" assignment={a} editable={editable} />
  </QueryClientProvider>,
);

beforeEach(() => vi.clearAllMocks());

describe('CaseLabelsEditor', () => {
  it('labels a case « Bug » with severity and note, then explains where the defect went', async () => {
    api.addCaseLabel.mockResolvedValue({ assignment: assignment({ labels: [bug] }), label: bug, defect_created: true });
    const user = userEvent.setup();
    renderEditor(assignment());
    await user.click(screen.getByRole('button', { name: '+ 🐞 Bug' }));
    expect(screen.getByText(/Une anomalie sera créée pour/)).toHaveTextContent('QA-7');
    await user.selectOptions(screen.getByLabelText('Sévérité'), 'critical');
    await user.type(screen.getByLabelText('Constat (facultatif)'), 'Le virement passe');
    await user.click(screen.getByRole('button', { name: '🐞 Étiqueter et créer l’anomalie' }));
    await waitFor(() => expect(api.addCaseLabel).toHaveBeenCalledWith('equipe', 'portail', 's2', 'a1',
      { kind: 'bug', severity: 'critical', note: 'Le virement passe' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Anomalie TKT-9 créée');
  });

  it('attaches the case to the open defect instead of duplicating it', async () => {
    const user = userEvent.setup();
    renderEditor(assignment({ defects: [{ id: 'd1', ticket_number: 'TKT-9', title: 'x', severity: 'major', status: 'open', is_regression: false }] }));
    await user.click(screen.getByRole('button', { name: '+ 🐞 Bug' }));
    expect(screen.getByText(/sera rattaché à l’anomalie ouverte/)).toHaveTextContent('TKT-9');
  });

  it('adds other labels in one click and removes a label', async () => {
    api.addCaseLabel.mockResolvedValue({ assignment: assignment(), label: { ...bug, kind: 'to_clarify', label: 'À clarifier', defect: null } });
    api.removeCaseLabel.mockResolvedValue({ assignment: assignment(), defect_outcome: 'deleted' });
    const user = userEvent.setup();
    renderEditor(assignment({ labels: [bug] }));
    expect(screen.queryByRole('button', { name: '+ 🐞 Bug' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '+ ❔ À clarifier' }));
    await waitFor(() => expect(api.addCaseLabel).toHaveBeenCalledWith('equipe', 'portail', 's2', 'a1', { kind: 'to_clarify' }));
    await user.click(screen.getByRole('button', { name: 'Retirer l’étiquette Bug' }));
    expect(await screen.findByRole('status')).toHaveTextContent('l’anomalie TKT-9, sur laquelle personne n’avait travaillé, est annulée');
  });

  it('is read-only when the sprint is closed or for viewers', () => {
    renderEditor(assignment({ labels: [bug] }), false);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('TKT-9')).toBeInTheDocument();
  });

  it('shows chips on the board card', () => {
    render(<CaseLabelChips labels={[bug]} />);
    expect(screen.getByText(/Bug · TKT-9/)).toBeInTheDocument();
  });
});
