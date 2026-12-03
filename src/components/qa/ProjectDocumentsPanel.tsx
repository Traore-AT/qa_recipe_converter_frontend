import { useMemo, useRef, useState, type DragEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { teamsApi } from '../../api/teams';
import { copyText } from '../../lib/clipboard';
import { downloadBlob, formatFileSize } from '../../lib/download';
import { getApiErrorMessage, getApiFieldErrors } from '../../lib/errors';
import { queryKeys } from '../../lib/queryKeys';
import { cn } from '../../lib/cn';
import type { ProjectDocument, ProjectFolder, ProjectFolderTree } from '../../types';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Input, Textarea } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/Toast';

interface Props {
  teamSlug: string;
  projectSlug: string;
}

type FolderForm = { mode: 'create'; parent: ProjectFolder | null } | { mode: 'edit'; folder: ProjectFolder };
type PendingDelete = { kind: 'folder'; folder: ProjectFolder } | { kind: 'document'; document: ProjectDocument };

const FILE_ICONS: Record<string, string> = {
  pdf: '📕', doc: '📘', docx: '📘', odt: '📘', rtf: '📘', txt: '📄', md: '📄',
  xls: '📗', xlsx: '📗', ods: '📗', csv: '📗', ppt: '📙', pptx: '📙', odp: '📙',
  png: '🖼️', jpg: '🖼️', jpeg: '🖼️', gif: '🖼️', webp: '🖼️', svg: '🖼️',
  mp4: '🎬', mov: '🎬', avi: '🎬', webm: '🎬', mp3: '🎧', wav: '🎧',
  zip: '🗜️', rar: '🗜️', '7z': '🗜️', gz: '🗜️',
};

/** Index id → dossier et id → profondeur (1 pour un dossier racine). */
function indexTree(roots: ProjectFolder[]) {
  const byId = new Map<string, ProjectFolder>();
  const depth = new Map<string, number>();
  const walk = (nodes: ProjectFolder[], level: number) => nodes.forEach(node => {
    byId.set(node.id, node);
    depth.set(node.id, level);
    walk(node.children, level + 1);
  });
  walk(roots, 1);
  return { byId, depth };
}

function pathTo(byId: Map<string, ProjectFolder>, id: string | null): ProjectFolder[] {
  const path: ProjectFolder[] = [];
  let node = id ? byId.get(id) : undefined;
  while (node) {
    path.unshift(node);
    node = node.parent ? byId.get(node.parent) : undefined;
  }
  return path;
}

/**
 * Espace documentaire du projet : dossiers d'environnement de test (URL copiable en un clic),
 * sous-dossiers et documents de tout type (guides utilisateurs, spécifications, captures…).
 */
export function ProjectDocumentsPanel({ teamSlug, projectSlug }: Props) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [form, setForm] = useState<FolderForm | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  const key = queryKeys.projectFolders(teamSlug, projectSlug);
  const { data: tree, isLoading, isError, error } = useQuery({
    queryKey: key,
    queryFn: () => teamsApi.listFolders(teamSlug, projectSlug),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });

  const { byId, depth } = useMemo(() => indexTree(tree?.results ?? []), [tree]);
  // Un dossier supprimé (par soi ou un collègue) ramène à son parent encore existant, sinon à la racine.
  const current = currentId ? byId.get(currentId) ?? null : null;
  const breadcrumb = pathTo(byId, current?.id ?? null);
  const canWrite = !!tree?.can_write;
  const canAddChild = canWrite && (!current || (depth.get(current.id) ?? 0) < (tree?.max_depth ?? 5));

  const deleteMutation = useMutation({
    mutationFn: (target: PendingDelete) => target.kind === 'folder'
      ? teamsApi.deleteFolder(teamSlug, projectSlug, target.folder.id)
      : teamsApi.deleteDocument(teamSlug, projectSlug, target.document.id),
    onSuccess: (_, target) => {
      if (target.kind === 'folder') {
        if (target.folder.id === currentId) setCurrentId(target.folder.parent);
        toast.success(`Dossier « ${target.folder.name} » supprimé.`);
      } else {
        toast.success(`« ${target.document.original_name} » supprimé.`);
      }
      setPendingDelete(null);
      refresh();
    },
  });

  if (isLoading) {
    return <div className="animate-pulse grid gap-4 md:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map(i => <div key={i} className="h-40 rounded-xl bg-surface-container-high" />)}</div>;
  }
  if (isError || !tree) {
    return <p role="alert" className="text-error">{getApiErrorMessage(error, 'Impossible de charger les dossiers du projet.')}</p>;
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-headline-md font-bold text-on-surface">📁 Environnements & documents</h2>
          <p className="text-body-sm text-on-surface-variant">
            {tree.folders_count} dossier(s) · {tree.documents_count} document(s) · {formatFileSize(tree.total_size)}
          </p>
        </div>
        {canAddChild && (
          <Button size="sm" onClick={() => setForm({ mode: 'create', parent: current })}>
            {current ? '+ Nouveau sous-dossier' : '+ Nouveau dossier'}
          </Button>
        )}
      </div>

      <nav aria-label="Fil d'Ariane" className="mb-4 flex flex-wrap items-center gap-1 text-body-sm">
        <button type="button" onClick={() => setCurrentId(null)}
                className={cn('cursor-pointer hover:underline', current ? 'text-primary' : 'font-semibold text-on-surface')}>
          Tous les dossiers
        </button>
        {breadcrumb.map((folder, index) => (
          <span key={folder.id} className="flex items-center gap-1">
            <span aria-hidden="true" className="text-on-surface-variant">/</span>
            {index === breadcrumb.length - 1 ? (
              <span aria-current="page" className="font-semibold text-on-surface">{folder.name}</span>
            ) : (
              <button type="button" onClick={() => setCurrentId(folder.id)} className="cursor-pointer text-primary hover:underline">{folder.name}</button>
            )}
          </span>
        ))}
      </nav>

      {!current ? (
        tree.results.length ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {tree.results.map(folder => <FolderCard key={folder.id} folder={folder} onOpen={() => setCurrentId(folder.id)} />)}
          </div>
        ) : (
          <Card>
            <div className="p-10 text-center">
              <p className="mb-2 text-headline-sm font-bold text-on-surface">Aucun dossier pour l'instant</p>
              <p className="mb-5 text-body-base text-on-surface-variant">
                Créez un dossier par environnement de test (recette, préproduction…) avec son URL,
                puis rangez-y les guides utilisateurs dans des sous-dossiers.
              </p>
              {canWrite && <Button onClick={() => setForm({ mode: 'create', parent: null })}>+ Créer le premier dossier</Button>}
            </div>
          </Card>
        )
      ) : (
        <FolderView
          teamSlug={teamSlug}
          projectSlug={projectSlug}
          folder={current}
          tree={tree}
          canWrite={canWrite}
          onOpen={setCurrentId}
          onEdit={() => setForm({ mode: 'edit', folder: current })}
          onDelete={target => setPendingDelete(target)}
          onUploaded={refresh}
        />
      )}

      {form && (
        <FolderFormModal
          teamSlug={teamSlug}
          projectSlug={projectSlug}
          form={form}
          onClose={() => setForm(null)}
          onSaved={folder => {
            setForm(null);
            refresh();
            if (form.mode === 'create') setCurrentId(folder.id);
            toast.success(form.mode === 'create' ? `Dossier « ${folder.name} » créé.` : 'Dossier mis à jour.');
          }}
        />
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        title={pendingDelete?.kind === 'folder' ? 'Supprimer le dossier ?' : 'Supprimer le document ?'}
        description={pendingDelete?.kind === 'folder'
          ? `« ${pendingDelete.folder.name} », ses sous-dossiers et ses ${pendingDelete.folder.documents_count} document(s) seront définitivement supprimés.`
          : `« ${pendingDelete?.kind === 'document' ? pendingDelete.document.original_name : ''} » sera définitivement supprimé.`}
        confirmLabel="Supprimer"
        loading={deleteMutation.isPending}
        error={deleteMutation.isError ? getApiErrorMessage(deleteMutation.error, 'Suppression impossible.') : undefined}
        onConfirm={() => pendingDelete && deleteMutation.mutate(pendingDelete)}
        onCancel={() => { setPendingDelete(null); deleteMutation.reset(); }}
      />
    </div>
  );
}

/** URL d'environnement : affichage, copie en un clic et ouverture dans un nouvel onglet. */
export function EnvironmentUrl({ url, compact = false }: { url: string; compact?: boolean }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const copy = async () => {
    if (await copyText(url)) {
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
      toast.success('URL copiée dans le presse-papiers.');
    } else {
      toast.error("Copie impossible : sélectionnez l'URL et copiez-la manuellement.");
    }
  };

  return (
    <div className={cn('flex items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest', compact ? 'p-1.5 pl-3' : 'p-2 pl-3')}>
      <span aria-hidden="true">🌐</span>
      <code className="min-w-0 flex-1 truncate text-body-sm text-on-surface" title={url}>{url}</code>
      <Button size="sm" variant={copied ? 'secondary' : 'primary'} onClick={copy} aria-label={`Copier l'URL ${url}`}>
        {copied ? '✓ Copiée' : '📋 Copier'}
      </Button>
      <a href={url} target="_blank" rel="noopener noreferrer"
         className="rounded-lg px-2 py-1.5 text-label-sm text-primary hover:bg-surface-container-low"
         aria-label={`Ouvrir ${url} dans un nouvel onglet`}>
        ↗
      </a>
    </div>
  );
}

function FolderCard({ folder, onOpen }: { folder: ProjectFolder; onOpen: () => void }) {
  return (
    <Card>
      <div className="flex h-full flex-col gap-3 p-1">
        <button type="button" onClick={onOpen} className="flex cursor-pointer items-start gap-3 text-left">
          <span className="text-3xl" aria-hidden="true">{folder.environment_url ? '🖥️' : '📁'}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body-base font-bold text-on-surface hover:text-primary">{folder.name}</span>
            {folder.description && <span className="line-clamp-2 block text-body-sm text-on-surface-variant">{folder.description}</span>}
          </span>
        </button>
        {folder.environment_url && <EnvironmentUrl url={folder.environment_url} compact />}
        <p className="mt-auto text-body-xs text-on-surface-variant">
          {folder.children.length} sous-dossier(s) · {folder.documents_count} document(s) · {formatFileSize(folder.total_size)}
        </p>
      </div>
    </Card>
  );
}

interface FolderViewProps extends Props {
  folder: ProjectFolder;
  tree: ProjectFolderTree;
  canWrite: boolean;
  onOpen: (id: string) => void;
  onEdit: () => void;
  onDelete: (target: PendingDelete) => void;
  onUploaded: () => void;
}

function FolderView({ teamSlug, projectSlug, folder, tree, canWrite, onOpen, onEdit, onDelete, onUploaded }: FolderViewProps) {
  return (
    <div className="space-y-6">
      <Card>
        <div className="space-y-3 p-1">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-headline-sm font-bold text-on-surface">{folder.environment_url ? '🖥️' : '📂'} {folder.name}</h3>
              {folder.description && <p className="mt-1 whitespace-pre-line text-body-sm text-on-surface-variant">{folder.description}</p>}
            </div>
            {canWrite && (
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={onEdit}>✏️ Modifier</Button>
                {folder.can_delete && <Button size="sm" variant="ghost" onClick={() => onDelete({ kind: 'folder', folder })}>🗑️ Supprimer</Button>}
              </div>
            )}
          </div>
          {folder.environment_url && <EnvironmentUrl url={folder.environment_url} />}
        </div>
      </Card>

      {folder.children.length > 0 && (
        <section>
          <h4 className="mb-3 text-label-lg font-bold text-on-surface">Sous-dossiers ({folder.children.length})</h4>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {folder.children.map(child => (
              <button key={child.id} type="button" onClick={() => onOpen(child.id)}
                      className="flex cursor-pointer items-center gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-left transition-colors hover:border-primary/60">
                <span className="text-2xl" aria-hidden="true">📁</span>
                <span className="min-w-0">
                  <span className="block truncate text-body-sm font-semibold text-on-surface">{child.name}</span>
                  <span className="block text-body-xs text-on-surface-variant">{child.documents_count} document(s)</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section>
        <h4 className="mb-3 text-label-lg font-bold text-on-surface">Documents ({folder.documents.length})</h4>
        {canWrite && (
          <UploadZone teamSlug={teamSlug} projectSlug={projectSlug} folder={folder} tree={tree} onUploaded={onUploaded} />
        )}
        {folder.documents.length ? (
          <Card className="mt-4">
            <ul className="divide-y divide-outline-variant">
              {folder.documents.map(doc => (
                <DocumentRow key={doc.id} teamSlug={teamSlug} projectSlug={projectSlug} document={doc}
                             onDelete={() => onDelete({ kind: 'document', document: doc })} />
              ))}
            </ul>
          </Card>
        ) : (
          <p className="mt-4 text-body-sm text-on-surface-variant">Aucun document dans ce dossier.</p>
        )}
      </section>
    </div>
  );
}

function DocumentRow({ teamSlug, projectSlug, document: doc, onDelete }: Props & { document: ProjectDocument; onDelete: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<'open' | 'download' | null>(null);

  const download = async () => {
    setBusy('download');
    try {
      downloadBlob(await teamsApi.downloadDocument(teamSlug, projectSlug, doc.id), doc.original_name);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Téléchargement impossible.'));
    } finally {
      setBusy(null);
    }
  };

  const preview = async () => {
    // L'onglet est ouvert immédiatement (dans le geste de l'utilisateur) pour ne pas être bloqué.
    const tab = window.open('', '_blank');
    setBusy('open');
    try {
      const blob = await teamsApi.downloadDocument(teamSlug, projectSlug, doc.id, true);
      const url = URL.createObjectURL(blob);
      if (tab) tab.location.href = url;
      else downloadBlob(blob, doc.original_name);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      tab?.close();
      toast.error(getApiErrorMessage(err, 'Ouverture impossible.'));
    } finally {
      setBusy(null);
    }
  };

  const author = doc.uploaded_by_user?.full_name || doc.uploaded_by_user?.username;
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <span className="text-2xl" aria-hidden="true">{FILE_ICONS[doc.extension] ?? '📎'}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-body-sm font-semibold text-on-surface" title={doc.original_name}>{doc.original_name}</p>
        <p className="text-body-xs text-on-surface-variant">
          {formatFileSize(doc.size)} · {new Date(doc.uploaded_at).toLocaleDateString('fr-FR')}{author ? ` · ${author}` : ''}
          {doc.description ? ` · ${doc.description}` : ''}
        </p>
      </div>
      <div className="flex gap-1">
        {doc.previewable && (
          <Button size="sm" variant="ghost" onClick={preview} loading={busy === 'open'} aria-label={`Ouvrir ${doc.original_name}`}>👁️ Ouvrir</Button>
        )}
        <Button size="sm" variant="secondary" onClick={download} loading={busy === 'download'} aria-label={`Télécharger ${doc.original_name}`}>⬇️ Télécharger</Button>
        {doc.can_delete && (
          <Button size="sm" variant="ghost" onClick={onDelete} aria-label={`Supprimer ${doc.original_name}`}>🗑️</Button>
        )}
      </div>
    </li>
  );
}

function UploadZone({ teamSlug, projectSlug, folder, tree, onUploaded }: Props & { folder: ProjectFolder; tree: ProjectFolderTree; onUploaded: () => void }) {
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [description, setDescription] = useState('');
  const [rejected, setRejected] = useState<string[]>([]);
  const [progress, setProgress] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const maxMb = Math.round(tree.max_file_size / (1024 * 1024));

  const mutation = useMutation({
    mutationFn: () => teamsApi.uploadDocuments(teamSlug, projectSlug, folder.id, files, description.trim(), setProgress),
    onSuccess: result => {
      toast.success(`${result.count} document(s) ajouté(s) dans « ${folder.name} ».`);
      setFiles([]);
      setDescription('');
      setProgress(0);
      onUploaded();
    },
    onError: () => setProgress(0),
  });

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const accepted: File[] = [];
    const refused: string[] = [];
    Array.from(list).forEach(file => {
      const ext = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
      if (file.name.includes('.') && tree.blocked_extensions.includes(ext)) refused.push(`${file.name} : exécutables et scripts non acceptés.`);
      else if (file.size === 0) refused.push(`${file.name} : fichier vide.`);
      else if (file.size > tree.max_file_size) refused.push(`${file.name} : dépasse ${maxMb} Mo.`);
      else accepted.push(file);
    });
    setRejected(refused);
    setFiles(prev => [...prev, ...accepted.filter(f => !prev.some(p => p.name === f.name && p.size === f.size))].slice(0, 20));
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    addFiles(event.dataTransfer.files);
  };

  const fieldErrors = mutation.isError ? getApiFieldErrors(mutation.error) : {};
  return (
    <div className="space-y-3">
      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click(); } }}
        onDragEnter={e => { e.preventDefault(); setDragActive(true); }}
        onDragOver={e => e.preventDefault()}
        onDragLeave={() => setDragActive(false)}
        onDrop={onDrop}
        className={cn(
          'flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-outline-variant bg-surface-container-lowest px-6 py-6 text-center transition-colors',
          'hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-primary',
          dragActive && 'border-primary bg-primary-fixed/40',
        )}
      >
        <span className="text-2xl" aria-hidden="true">⬆️</span>
        <p className="text-label-lg font-semibold text-on-surface">Déposez vos documents ici ou cliquez pour les choisir</p>
        <p className="text-body-sm text-on-surface-variant">Tous formats (PDF, Word, Excel, images, vidéos, archives…) · {maxMb} Mo max par fichier · 20 fichiers par envoi</p>
        <input ref={inputRef} type="file" multiple className="sr-only" aria-label="Choisir des documents"
               onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
      </div>

      {rejected.length > 0 && (
        <ul role="alert" className="list-disc pl-5 text-body-sm text-error">{rejected.map(r => <li key={r}>{r}</li>)}</ul>
      )}

      {files.length > 0 && (
        <Card>
          <div className="space-y-3 p-1">
            <ul className="space-y-1">
              {files.map(file => (
                <li key={`${file.name}-${file.size}`} className="flex items-center gap-2 text-body-sm">
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <span className="text-on-surface-variant">{formatFileSize(file.size)}</span>
                  <button type="button" className="cursor-pointer text-on-surface-variant hover:text-error" aria-label={`Retirer ${file.name}`}
                          disabled={mutation.isPending} onClick={() => setFiles(prev => prev.filter(f => f !== file))}>✕</button>
                </li>
              ))}
            </ul>
            <Input label="Description (facultatif)" maxLength={300} placeholder="Ex. : Guide utilisateur v1.2 — module Paiement"
                   value={description} onChange={e => setDescription(e.target.value)} />
            {mutation.isPending && (
              <div className="h-2 overflow-hidden rounded-full bg-surface-container-high" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-primary transition-all" style={{ width: `${progress}%` }} />
              </div>
            )}
            {mutation.isError && (
              <p role="alert" className="text-body-sm text-error">
                {fieldErrors.files || getApiErrorMessage(mutation.error, "L'envoi a échoué.")}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" disabled={mutation.isPending} onClick={() => { setFiles([]); mutation.reset(); }}>Annuler</Button>
              <Button size="sm" loading={mutation.isPending} onClick={() => mutation.mutate()}>
                Envoyer {files.length} fichier(s)
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

function FolderFormModal({ teamSlug, projectSlug, form, onClose, onSaved }: Props & {
  form: FolderForm;
  onClose: () => void;
  onSaved: (folder: ProjectFolder) => void;
}) {
  const initial = form.mode === 'edit' ? form.folder : null;
  const [values, setValues] = useState({
    name: initial?.name ?? '',
    environment_url: initial?.environment_url ?? '',
    description: initial?.description ?? '',
  });
  const mutation = useMutation({
    mutationFn: () => {
      const data = { ...values, name: values.name.trim(), environment_url: values.environment_url.trim() };
      return form.mode === 'edit'
        ? teamsApi.updateFolder(teamSlug, projectSlug, form.folder.id, data)
        : teamsApi.createFolder(teamSlug, projectSlug, { ...data, parent: form.parent?.id ?? null });
    },
    onSuccess: onSaved,
  });
  const errors = mutation.isError ? getApiFieldErrors(mutation.error) : {};
  const urlLooksWrong = !!values.environment_url.trim() && !/^https?:\/\/\S+$/i.test(values.environment_url.trim());
  const title = form.mode === 'edit'
    ? 'Modifier le dossier'
    : form.parent ? `Nouveau sous-dossier dans « ${form.parent.name} »` : 'Nouveau dossier';

  return (
    <Modal open onClose={onClose} labelledBy="folder-form-title" maxWidth="max-w-md" className="p-4 sm:p-7">
      <form onSubmit={e => { e.preventDefault(); if (values.name.trim() && !urlLooksWrong) mutation.mutate(); }}>
        <h3 id="folder-form-title" className="mb-5 text-headline-sm font-bold text-on-surface">{title}</h3>
        <div className="space-y-4">
          <Input label="Nom *" maxLength={120} autoFocus placeholder={form.mode === 'create' && !form.parent ? 'Ex. : Recette, Préproduction' : 'Ex. : Guides utilisateurs'}
                 value={values.name} error={errors.name} onChange={e => setValues(v => ({ ...v, name: e.target.value }))} />
          <Input label="URL de l'environnement de test" type="url" maxLength={500} placeholder="https://recette.mon-app.com"
                 hint="Facultatif — copiable en un clic depuis le dossier."
                 value={values.environment_url}
                 error={errors.environment_url || (urlLooksWrong ? "L'URL doit commencer par http:// ou https://." : undefined)}
                 onChange={e => setValues(v => ({ ...v, environment_url: e.target.value }))} />
          <Textarea label="Description" rows={3} placeholder="Version déployée, comptes de test à demander, remarques…"
                    value={values.description} onChange={e => setValues(v => ({ ...v, description: e.target.value }))} />
        </div>
        {mutation.isError && !errors.name && !errors.environment_url && (
          <p role="alert" className="mt-3 text-error">{errors.parent || getApiErrorMessage(mutation.error, 'Enregistrement impossible.')}</p>
        )}
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" disabled={!values.name.trim() || urlLooksWrong} loading={mutation.isPending}>
            {form.mode === 'edit' ? 'Enregistrer' : 'Créer'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
