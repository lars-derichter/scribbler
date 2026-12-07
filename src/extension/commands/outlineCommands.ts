import { openManifest } from '../project/projectManager';
import { pickProject, registerCommand, type Services } from '../services';

export function registerOutlineCommands(services: Services): void {
  const { manager, outline } = services;

  registerCommand(services, 'scribbler.refreshOutline', async () => {
    await Promise.all(
      manager.list().map((project) => manager.reload(project, { all: true })),
    );
  });

  registerCommand(services, 'scribbler.openManifest', async (arg) => {
    const [element] = outline.targets(arg);
    const project = await pickProject(services, element);
    if (project) {
      await openManifest(project, project.errors[0]?.line);
    }
  });
}
