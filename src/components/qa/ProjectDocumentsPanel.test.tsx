import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectDocument, ProjectFolder, ProjectFolderTree } from '../../types';
import { ProjectDocumentsPanel } from './ProjectDocumentsPanel';

const { api } = vi.hoisted(() => ({
  api: {
    listFolders: vi.fn(), createFolder: vi.fn(), updateFolder: vi.fn(), deleteFolder: vi.fn(),
    uploadDocuments: vi.fn(), deleteDocument: vi.fn(), downloadDocument: vi.fn(), updateDocument: vi.fn(),
  },
}));
vi.mock('../../api/teams', () => ({ teamsApi: api }));

const doc: ProjectDocument = {
  id: 'd1', folder: 'f2', original_name: 'Guide utilisateur.pdf', extension: 'pdf', size: 2048,
  content_type: 'application/pdf', description: 'v1.2', previewable: true,
  uploaded_by_user: { id: 1, username: 'owner', full_name: 'Awa Owner' },
  uploaded_at: '2026-12-01T10:00:00Z', can_delete: true,
};

const folder = (over: Partial<ProjectFolder>): ProjectFolder => ({
  id: 'f', parent: null, name: 'Dossier', description: '', environment_url: '', created_by_user: null,
  created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z', can_delete: true,
  documents: [], children: [], documents_count: 0, total_size: 0, ...over,
});

const guides = folder({ id: 'f2', parent: 'f1', name: 'Guides utilisateurs', documents: [doc], documents_count: 1, total_size: 2048 });
const recette = folder({
  id: 'f1', name: 'Recette', environment_url: 'https://recette.example.com', children: [guides],
  documents_count: 1, total_size: 2048, description: 'Version 3.4 déployée',
});
const tree: ProjectFolderTree = {
  results: [recette], folders_count: 2, documents_count: 1, total_size: 2048, can_write: true,
  max_depth: 5, max_file_size: 50 * 1024 * 1024, blocked_extensions: ['.exe', '.bat'],
};

const renderPanel = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProjectDocumentsPanel teamSlug="equipe" projectSlug="portail" />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.listFolders.mockResolvedValue(tree);
});

describe('ProjectDocumentsPanel', () => {
  it('lists environment folders and copies their URL in one click', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderPanel();

    expect(await screen.findByText('Recette')).toBeInTheDocument();
    expect(screen.getByText('https://recette.example.com')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: "Copier l'URL https://recette.example.com" }));
    expect(writeText).toHaveBeenCalledWith('https://recette.example.com');
    expect(await screen.findByRole('button', { name: "Copier l'URL https://recette.example.com" })).toHaveTextContent('Copiée');
    expect(screen.getByRole('link', { name: /Ouvrir https:\/\/recette.example.com/ })).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('creates a root folder with its environment URL', async () => {
    const user = userEvent.setup();
    api.createFolder.mockResolvedValue(folder({ id: 'f9', name: 'Préprod' }));
    renderPanel();

    await user.click(await screen.findByRole('button', { name: '+ Nouveau dossier' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Nom *'), 'Préprod');
    await user.type(within(dialog).getByLabelText("URL de l'environnement de test"), 'ftp://x');
    expect(within(dialog).getByRole('button', { name: 'Créer' })).toBeDisabled();
    await user.clear(within(dialog).getByLabelText("URL de l'environnement de test"));
    await user.type(within(dialog).getByLabelText("URL de l'environnement de test"), 'https://preprod.example.com');
    await user.click(within(dialog).getByRole('button', { name: 'Créer' }));

    await waitFor(() => expect(api.createFolder).toHaveBeenCalledWith('equipe', 'portail', {
      name: 'Préprod', environment_url: 'https://preprod.example.com', description: '', parent: null,
    }));
  });

  it('navigates into sub-folders and creates one inside the current folder', async () => {
    const user = userEvent.setup();
    api.createFolder.mockResolvedValue(folder({ id: 'f3', parent: 'f1', name: 'Admin' }));
    renderPanel();

    await user.click(await screen.findByRole('button', { name: /Recette/ }));
    expect(screen.getByText('Version 3.4 déployée')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Guides utilisateurs/ }));
    expect(screen.getByText('Guide utilisateur.pdf')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: "Fil d'Ariane" })).toHaveTextContent('Tous les dossiers/Recette/Guides utilisateurs');

    await user.click(screen.getByRole('button', { name: '+ Nouveau sous-dossier' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Nouveau sous-dossier dans « Guides utilisateurs »');
    await user.type(within(dialog).getByLabelText('Nom *'), 'Admin');
    await user.click(within(dialog).getByRole('button', { name: 'Créer' }));
    await waitFor(() => expect(api.createFolder).toHaveBeenCalledWith('equipe', 'portail', expect.objectContaining({ name: 'Admin', parent: 'f2' })));
  });

  it('uploads several documents and refuses executables', async () => {
    const user = userEvent.setup({ applyAccept: false });
    api.uploadDocuments.mockResolvedValue({ results: [], count: 2 });
    renderPanel();
    await user.click(await screen.findByRole('button', { name: /Recette/ }));

    const input = screen.getByLabelText('Choisir des documents');
    await user.upload(input, [
      new File(['%PDF'], 'guide.pdf', { type: 'application/pdf' }),
      new File(['PK'], 'procedure.docx'),
      new File(['MZ'], 'setup.exe'),
    ]);
    expect(screen.getByRole('alert')).toHaveTextContent('setup.exe');
    await user.type(screen.getByLabelText('Description (facultatif)'), 'Guides v2');
    await user.click(screen.getByRole('button', { name: 'Envoyer 2 fichier(s)' }));

    await waitFor(() => expect(api.uploadDocuments).toHaveBeenCalled());
    const [, , folderId, files, description] = api.uploadDocuments.mock.calls[0];
    expect(folderId).toBe('f1');
    expect((files as File[]).map(f => f.name)).toEqual(['guide.pdf', 'procedure.docx']);
    expect(description).toBe('Guides v2');
  });

  it('downloads and deletes a document', async () => {
    const user = userEvent.setup();
    api.downloadDocument.mockResolvedValue(new Blob(['%PDF']));
    api.deleteDocument.mockResolvedValue(undefined);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    renderPanel();
    await user.click(await screen.findByRole('button', { name: /Recette/ }));
    await user.click(screen.getByRole('button', { name: /Guides utilisateurs/ }));

    await user.click(screen.getByRole('button', { name: 'Télécharger Guide utilisateur.pdf' }));
    await waitFor(() => expect(api.downloadDocument).toHaveBeenCalledWith('equipe', 'portail', 'd1'));

    await user.click(screen.getByRole('button', { name: 'Supprimer Guide utilisateur.pdf' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Supprimer' }));
    await waitFor(() => expect(api.deleteDocument).toHaveBeenCalledWith('equipe', 'portail', 'd1'));
  });

  it('is read-only for viewers', async () => {
    api.listFolders.mockResolvedValue({ ...tree, can_write: false });
    const user = userEvent.setup();
    renderPanel();
    await user.click(await screen.findByRole('button', { name: /Recette/ }));
    expect(screen.queryByRole('button', { name: /Nouveau/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Choisir des documents')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Modifier/ })).not.toBeInTheDocument();
  });

  it('explains the feature when the project has no folder', async () => {
    api.listFolders.mockResolvedValue({ ...tree, results: [], folders_count: 0, documents_count: 0, total_size: 0 });
    renderPanel();
    expect(await screen.findByText("Aucun dossier pour l'instant")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Créer le premier dossier' })).toBeInTheDocument();
  });
});
