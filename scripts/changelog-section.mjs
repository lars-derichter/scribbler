// Prints the CHANGELOG.md section of one version, for the release notes:
//   node scripts/changelog-section.mjs 0.1.0 [CHANGELOG.md]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * The body of the `## [version]` section of a Keep a Changelog file,
 * without its heading, the link definitions at the end, or blank lines
 * around it. Throws when the section is missing or empty.
 */
export function changelogSection(text, version) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((line) => {
    const match = /^## \[([^\]]+)\]/.exec(line);
    return match?.[1] === version;
  });
  if (start === -1) {
    throw new Error(`CHANGELOG.md has no section for ${version}.`);
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  // A link definition can wrap: prettier moves a long URL to an indented
  // line of its own. Drop the definition and its continuation lines.
  let inDefinition = false;
  const body = (end === -1 ? rest : rest.slice(0, end))
    .filter((line) => {
      if (/^\[[^\]]+\]:/.test(line)) inDefinition = true;
      else if (!/^\s+\S/.test(line)) inDefinition = false;
      return !inDefinition;
    })
    .join('\n')
    .trim();
  if (body === '') {
    throw new Error(`The CHANGELOG.md section for ${version} is empty.`);
  }
  return `${body}\n`;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [version, file = 'CHANGELOG.md'] = process.argv.slice(2);
  try {
    if (!version) {
      throw new Error('Usage: changelog-section.mjs <version> [file]');
    }
    process.stdout.write(changelogSection(readFileSync(file, 'utf8'), version));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
