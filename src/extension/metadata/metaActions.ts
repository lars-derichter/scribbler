import { toggleInclude } from '../../core/choices';
import { isReservedId, type LabelDef, NO_LABEL } from '../../core/manifest';
import { showInfo, UserError } from '../notify';
import type { Project } from '../project/project';
import type { ProjectManager } from '../project/projectManager';
import { applyEdit } from '../project/transaction';
import { writeFrontMatter } from './frontMatterWriter';

/** Front matter keys the metadata commands and the inspector change. */
export type MetaKey = 'status' | 'label' | 'include' | 'synopsis' | 'target';

/**
 * Sets one front matter key on every scribble in `ids` (`undefined`
 * removes it, which means "inherit" for cascading keys). Returns the
 * number of files that changed.
 */
export function setMetaKey(
  manager: ProjectManager,
  project: Project,
  ids: readonly string[],
  key: MetaKey,
  value: string | number | boolean | undefined,
): Promise<number> {
  return writeFrontMatter(
    manager,
    project,
    ids.map((nodeId) => ({ nodeId, changes: { [key]: value } })),
  );
}

/**
 * Toggles Include in Export for the scribbles in `ids`: a selection with
 * any exported scribble is excluded, otherwise it is included. Says so when
 * an ancestor keeps some of them excluded.
 */
export async function toggleIncludeFor(
  manager: ProjectManager,
  project: Project,
  ids: readonly string[],
): Promise<void> {
  const resolver = project.metaResolver();
  if (!resolver) {
    return;
  }
  const targets = ids.map((id) => ({
    exported: resolver.resolve(id)?.exported ?? true,
    own: project.scribbles.get(id)?.meta.include,
    inherited: resolver.inherited(id, 'include')?.value ?? true,
  }));
  const values = toggleInclude(targets);
  const edits = ids.flatMap((nodeId, index) => {
    const value = values[index];
    return value === 'keep' ? [] : [{ nodeId, changes: { include: value } }];
  });
  await writeFrontMatter(manager, project, edits);
  if (targets.some((target) => target.exported)) {
    return;
  }
  const stuck = ids.filter((id) => project.resolve(id)?.exported === false);
  const [first] = stuck;
  const via =
    first === undefined ? undefined : project.resolve(first)?.excludedVia;
  if (first === undefined || !via) {
    return;
  }
  const title = (id: string) => project.scribbles.get(id)?.title ?? id;
  const who =
    stuck.length === 1 ? title(first) : `${stuck.length} of these scribbles`;
  const cause =
    via.kind === 'ancestor'
      ? `${title(via.nodeId ?? '')} above ${stuck.length === 1 ? 'it' : 'them'} is excluded`
      : `the scribbles above ${stuck.length === 1 ? 'it' : 'them'} are excluded by the ${via.kind} defaults`;
  showInfo(
    `${who} stay${stuck.length === 1 ? 's' : ''} out of exports because ${cause}.`,
  );
}

/** Adds a label to the manifest; returns its id. */
export async function addLabel(
  manager: ProjectManager,
  project: Project,
  label: LabelDef,
): Promise<string> {
  if (label.id === NO_LABEL || isReservedId(label.id)) {
    throw new UserError(
      `The label id '${label.id}' is reserved for Scribbles. Use another id.`,
    );
  }
  await project.run(() =>
    applyEdit(manager, project, ({ manifest }) =>
      manifest.labels.some((candidate) => candidate.id === label.id)
        ? undefined
        : { manifest: { ...manifest, labels: [...manifest.labels, label] } },
    ),
  );
  return label.id;
}
