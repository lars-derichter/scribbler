import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';

interface Step {
  id: string;
  title: string;
  description: string;
  media: { markdown?: string };
  completionEvents?: string[];
}

interface Manifest {
  contributes: {
    walkthroughs?: { id: string; title: string; steps: Step[] }[];
    views: Record<string, { id: string }[]>;
  };
}

suite('Walkthrough', () => {
  const extension = vscode.extensions.getExtension('lars-derichter.scribbler');
  const manifest = extension?.packageJSON as Manifest;
  const walkthrough = manifest.contributes.walkthroughs?.find(
    (candidate) => candidate.id === 'gettingStarted',
  );
  const steps = walkthrough?.steps ?? [];

  test('Get Started with Scribbler is contributed with 5 to 9 steps', () => {
    assert.equal(walkthrough?.title, 'Get Started with Scribbler');
    assert.ok(steps.length >= 5 && steps.length <= 9, `${steps.length} steps`);
  });

  test('every command a step runs or waits for exists', async () => {
    const commands = new Set(await vscode.commands.getCommands());
    const referenced = steps.flatMap((step) => [
      ...[...step.description.matchAll(/\(command:([\w.-]+)/g)].map(
        (match) => match[1] ?? '',
      ),
      ...(step.completionEvents ?? [])
        .filter((event) => event.startsWith('onCommand:'))
        .map((event) => event.slice('onCommand:'.length)),
    ]);
    assert.ok(referenced.length >= steps.length);
    const missing = referenced.filter((command) => !commands.has(command));
    assert.deepEqual(missing, []);
  });

  test('steps tick on every common route, and never on their own', () => {
    const events = (id: string) =>
      steps.find((step) => step.id === id)?.completionEvents ?? [];
    for (const command of [
      'scribbler.inspector.focus',
      'scribbler.setStatus',
      'scribbler.setLabel',
    ]) {
      assert.ok(events('inspector').includes(`onCommand:${command}`), command);
    }
    assert.ok(
      events('import').includes('onCommand:scribbler.importMarkdownHere'),
    );
    assert.ok(events('export').includes('onCommand:scribbler.exportSelection'));
    // Create Project's Set Up… runs the command, so this ticks there too.
    assert.ok(
      events('writingSetup').includes(
        'onCommand:scribbler.setUpWritingEnvironment',
      ),
    );
    for (const command of [
      'scribbler.review.focus',
      'scribbler.addComment',
      'scribbler.suggestDeletion',
    ]) {
      assert.ok(events('review').includes(`onCommand:${command}`), command);
    }
    // onView fires whenever a view becomes visible, such as the Inspector
    // appearing with a new project: the step would tick by itself.
    assert.deepEqual(
      steps.flatMap((step) =>
        (step.completionEvents ?? []).filter((event) =>
          event.startsWith('onView:'),
        ),
      ),
      [],
    );
  });

  test('every step has a button, its markdown and views that exist', () => {
    const root = extension?.extensionPath ?? '';
    const views = new Set(
      Object.values(manifest.contributes.views)
        .flat()
        .map((view) => view.id),
    );
    for (const step of steps) {
      assert.match(step.description, /\n\[[^\]]+\]\(command:/, step.id);
      const markdown = step.media.markdown ?? '';
      assert.ok(fs.existsSync(path.join(root, markdown)), markdown);
      for (const event of step.completionEvents ?? []) {
        if (event.startsWith('onView:')) {
          assert.ok(views.has(event.slice('onView:'.length)), event);
        }
      }
    }
  });
});
