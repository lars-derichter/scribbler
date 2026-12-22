import type { Resolved } from '../../core/cascade';
import { NO_LABEL } from '../../core/manifest';
import {
  exclusionPhrase,
  isKnownLabel,
  isKnownStatus,
  sourcePhrase,
  unknownIds,
} from '../../core/metadata';
import {
  countedSections,
  formatNumber,
  formatPercent,
  progress,
} from '../../core/words';
import { placeOf } from '../links/linkDocuments';
import { MANIFEST_FILE, type Project } from '../project/project';
import {
  INHERIT_VALUE,
  type ProgressInfo,
  type ProjectState,
  type ScribblesState,
  type SelectField,
} from '../../core/inspectorProtocol';

/** The value all items share, or `null` when they differ. */
function shared<T>(values: readonly T[]): T | null {
  const [first] = values;
  return values.every((value) => value === first) ? (first as T) : null;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function progressInfo(
  words: number,
  target: number | undefined,
  locale: string,
): ProgressInfo | undefined {
  const fraction = progress(words, target);
  if (fraction === undefined || target === undefined) {
    return undefined;
  }
  return {
    text: `${formatNumber(words, locale)} / ${formatNumber(target, locale)} words (${formatPercent(fraction, locale)})`,
    fraction: Math.min(fraction, 1),
  };
}

/** The state of the inspector for scribbles `ids` (all in `project`). */
export function scribblesState(
  project: Project,
  ids: readonly string[],
  locale: string,
): ScribblesState | undefined {
  const manifest = project.manifest;
  const resolver = project.metaResolver();
  const scribbles = ids.flatMap((id) => {
    const scribble = project.scribbles.get(id);
    const resolved = resolver?.resolve(id);
    return scribble && resolved ? [{ scribble, resolved }] : [];
  });
  if (!manifest || !resolver || scribbles.length === 0) {
    return undefined;
  }
  const title = (id: string) => project.scribbles.get(id)?.title ?? id;
  const single = scribbles.length === 1 ? scribbles[0] : undefined;

  /** The muted line for inherited values: where they come from. */
  const inheritNote = (sources: Resolved<unknown>[]): string | undefined => {
    const phrases = sources.map((source) => sourcePhrase(source.source, title));
    const phrase = shared(phrases);
    if (phrase === null) {
      return 'Inherited from different places';
    }
    return phrase && capitalize(phrase);
  };

  // Status
  const statusOwn = scribbles.map(({ scribble }) => {
    const own = scribble.meta.status;
    return own !== undefined && isKnownStatus(manifest, own)
      ? own
      : INHERIT_VALUE;
  });
  const statusInherited = scribbles.map(
    ({ scribble }) =>
      resolver.inherited(scribble.id, 'status') ?? {
        value: undefined,
        source: { kind: 'builtin' as const },
      },
  );
  const statusName = (id: string | undefined) =>
    manifest.statuses.find((status) => status.id === id)?.label ?? id ?? '';
  const inheritedStatus = shared(
    statusInherited.map(({ value }) => statusName(value)),
  );
  const status: SelectField = {
    value: shared(statusOwn),
    options: [
      {
        value: INHERIT_VALUE,
        label: inheritedStatus ? `Inherit (${inheritedStatus})` : 'Inherit',
      },
      ...manifest.statuses.map((def) => ({ value: def.id, label: def.label })),
    ],
  };
  if (status.value === INHERIT_VALUE) {
    status.note = inheritNote(statusInherited);
  }
  const statusIcon = shared(
    scribbles.map(
      ({ resolved }) =>
        manifest.statuses.find((def) => def.id === resolved.status.value)?.icon,
    ),
  );
  if (statusIcon) {
    status.icon = statusIcon;
  }

  // Label
  const labelOwn = scribbles.map(({ scribble }) => {
    const own = scribble.meta.label;
    return own !== undefined && isKnownLabel(manifest, own)
      ? own
      : INHERIT_VALUE;
  });
  const labelInherited = scribbles.map(
    ({ scribble }) =>
      resolver.inherited(scribble.id, 'label') ?? {
        value: undefined,
        source: { kind: 'builtin' as const },
      },
  );
  const labelName = (id: string | undefined) =>
    manifest.labels.find((def) => def.id === id)?.label ?? 'no label';
  const inheritedLabel = shared(
    labelInherited.map(({ value }) => labelName(value)),
  );
  const label: SelectField = {
    value: shared(labelOwn),
    options: [
      {
        value: INHERIT_VALUE,
        label: inheritedLabel ? `Inherit (${inheritedLabel})` : 'Inherit',
      },
      { value: NO_LABEL, label: 'No label' },
      ...manifest.labels.map((def) => ({ value: def.id, label: def.label })),
    ],
  };
  if (label.value === INHERIT_VALUE) {
    label.note = inheritNote(labelInherited);
  }
  const labelColor = shared(
    scribbles.map(
      ({ resolved }) =>
        manifest.labels.find((def) => def.id === resolved.label.value)?.color,
    ),
  );
  if (labelColor) {
    label.color = labelColor;
  }

  // Include in export
  const includeOwn = scribbles.map(({ scribble }) =>
    scribble.meta.include === undefined
      ? INHERIT_VALUE
      : scribble.meta.include
        ? 'include'
        : 'exclude',
  );
  const includeInherited = scribbles.map(
    ({ scribble }) =>
      resolver.inherited(scribble.id, 'include') ?? {
        value: true,
        source: { kind: 'builtin' as const },
      },
  );
  const inheritedInclude = shared(includeInherited.map(({ value }) => value));
  const include: SelectField = {
    value: shared(includeOwn),
    options: [
      {
        value: INHERIT_VALUE,
        label:
          inheritedInclude === null
            ? 'Inherit'
            : `Inherit (${inheritedInclude ? 'included' : 'excluded'})`,
      },
      { value: 'include', label: 'Include' },
      { value: 'exclude', label: 'Exclude' },
    ],
  };
  const excluded = scribbles.filter(({ resolved }) => !resolved.exported);
  if (single && excluded.length === 1) {
    include.note = exclusionPhrase(single.resolved, title);
  } else if (excluded.length > 0) {
    include.note =
      excluded.length === scribbles.length
        ? 'All excluded from export'
        : `${excluded.length} of ${scribbles.length} excluded from export`;
  } else if (include.value === INHERIT_VALUE) {
    include.note = inheritNote(includeInherited);
  }

  // Words; a scribble selected with its parent counts once.
  const ownWords = scribbles.reduce(
    (sum, { scribble }) => sum + scribble.words,
    0,
  );
  const subtree = new Set<string>();
  let hasChildren = false;
  for (const { scribble } of scribbles) {
    const node = project.locate(scribble.id)?.node;
    const visit = (current: typeof node) => {
      if (!current) {
        return;
      }
      subtree.add(current.id);
      (current.children ?? []).forEach(visit);
    };
    if ((node?.children?.length ?? 0) > 0) {
      hasChildren = true;
    }
    visit(node);
  }
  const allWords = [...subtree].reduce(
    (sum, id) => sum + (project.scribbles.get(id)?.words ?? 0),
    0,
  );
  const targets = scribbles.map(({ scribble }) => scribble.meta.target);
  const sharedTarget = shared(targets);
  const allTargets = targets.every((target) => target !== undefined);

  const warnings: string[] = [];
  for (const { scribble } of scribbles) {
    const who = single ? 'The front matter' : `${scribble.title}:`;
    if (scribble.frontMatterError) {
      warnings.push(
        `${single ? 'The front matter' : `The front matter of ${scribble.title}`} is not valid YAML. Fix it in the file to change metadata here.`,
      );
    }
    for (const { key, id } of unknownIds(scribble.meta, manifest)) {
      warnings.push(
        `${who} names ${key} '${id}', which is not in ${MANIFEST_FILE}; the ${key} is inherited instead.`,
      );
    }
  }

  const state: ScribblesState = {
    kind: 'scribbles',
    projectKey: project.key,
    ids: scribbles.map(({ scribble }) => scribble.id),
    title: single
      ? single.scribble.title
      : `${formatNumber(scribbles.length, locale)} scribbles`,
    titleEditable: single !== undefined,
    synopsis: shared(
      scribbles.map(({ scribble }) => scribble.meta.synopsis ?? ''),
    ),
    status,
    label,
    include,
    target: sharedTarget,
    words: formatNumber(ownWords, locale),
    warnings,
  };
  if (hasChildren) {
    state.totalWords = formatNumber(allWords, locale);
  }
  if (single) {
    state.linkedFrom = project.backlinks(single.scribble.id).flatMap((id) => {
      const from = project.scribbles.get(id);
      return from
        ? [{ id, title: from.title, place: placeOf(project, id) }]
        : [];
    });
  }
  const info = allTargets
    ? progressInfo(
        ownWords,
        targets.reduce<number>((sum, target) => sum + (target ?? 0), 0),
        locale,
      )
    : undefined;
  if (info) {
    state.progress = info;
  }
  return state;
}

/** The project overview, shown when no scribble is selected. */
export function projectState(
  project: Project,
  locale: string,
): ProjectState | undefined {
  const manifest = project.manifest;
  if (!manifest) {
    return undefined;
  }
  const words = project.projectWords();
  const state: ProjectState = {
    kind: 'project',
    projectKey: project.key,
    title: project.title,
    words: formatNumber(words, locale),
    counted: countedSections(manifest).map((section) => section.title),
    projectTarget: manifest.targets.project,
    sessionTarget: manifest.targets.session,
  };
  const info = progressInfo(words, manifest.targets.project, locale);
  if (info) {
    state.projectProgress = info;
  }
  return state;
}

/** Why the Inspector changes nothing for a selection across projects. */
export function crossProjectMessage(projects: number): string {
  return `The selection spans ${projects} projects. Select scribbles of one project to change their metadata here.`;
}

/** The scribbles of a selection the Inspector shows no fields for. */
export interface LeftOut {
  /** Scribbles selected in all. */
  selected: number;
  /** Of these, how many have no file on disk. */
  missing: number;
  /** Of these, how many are in another project than the first one. */
  otherProject: number;
  /** How many projects the selection spans. */
  projects: number;
}

/**
 * Says in `state` which selected scribbles it leaves out, and why: an edit
 * must never look as if it changes the whole selection while it changes a
 * part. With scribbles left out the title counts them ("2 of 5
 * scribbles") and cannot be edited, even for one scribble left; across
 * projects every control is off.
 */
export function explainLeftOut(
  state: ScribblesState,
  leftOut: LeftOut,
  locale: string,
): void {
  const shown = state.ids.length;
  if (leftOut.selected <= shown) {
    return;
  }
  const count = (n: number) => formatNumber(n, locale);
  state.title = `${count(shown)} of ${count(leftOut.selected)} scribbles`;
  state.titleEditable = false;
  const notes: string[] = [];
  const of = `of the ${count(leftOut.selected)} selected scribbles`;
  if (leftOut.otherProject > 0) {
    const n = leftOut.otherProject;
    notes.push(
      `${count(n)} ${of} ${n === 1 ? 'is' : 'are'} left out: ${n === 1 ? 'it belongs' : 'they belong'} to ${leftOut.projects > 2 ? 'other projects' : 'another project'}.`,
    );
  }
  if (leftOut.missing > 0) {
    const n = leftOut.missing;
    notes.push(
      `${count(n)} ${of} ${n === 1 ? 'is' : 'are'} left out: ${n === 1 ? 'its file is' : 'their files are'} missing.`,
    );
  }
  state.warnings.unshift(...notes);
  if (leftOut.otherProject > 0) {
    state.disabled = crossProjectMessage(leftOut.projects);
  }
}
