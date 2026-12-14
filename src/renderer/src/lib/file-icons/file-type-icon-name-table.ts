import {
  FileBox,
  FileCog,
  FileJson,
  FileKey,
  FileLock,
  FileSliders,
  FileTerminal,
  FileText,
  type LucideIcon
} from 'lucide-react'
import { fileIconTable } from './file-icon-entries'

export const FILE_ICON_BY_NAME: Record<string, LucideIcon> = fileIconTable(
  [
    ['.babelrc', '.dockerignore', '.editorconfig', '.eslintrc', '.eslintrc.cjs', '.eslintrc.js'],
    FileSliders
  ],
  { '.eslintrc.json': FileJson },
  [
    ['.eslintrc.yaml', '.eslintrc.yml', '.gitattributes', '.gitignore', '.npmrc', '.prettierrc'],
    FileSliders
  ],
  { '.prettierrc.json': FileJson },
  [['.prettierrc.yaml', '.prettierrc.yml'], FileSliders],
  [['agents.md', 'authors'], FileText],
  [['bun.lock', 'bun.lockb', 'cargo.lock', 'cargo.toml'], FileBox],
  [['changelog', 'changelog.md'], FileText],
  { 'cmakelists.txt': FileCog, codeowners: FileKey, 'components.json': FileSliders },
  [['composer.json', 'composer.lock'], FileBox],
  [['contributing', 'contributing.md'], FileText],
  { copying: FileKey, dockerfile: FileCog },
  [['gemfile', 'go.mod', 'go.sum'], FileBox],
  { license: FileKey, makefile: FileTerminal, 'meson.build': FileCog, notice: FileKey },
  [
    [
      'package-lock.json',
      'package.json',
      'pipfile',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'poetry.lock',
      'pom.xml'
    ],
    FileBox
  ],
  [
    ['postcss.config.cjs', 'postcss.config.js', 'postcss.config.mjs', 'postcss.config.ts'],
    FileSliders
  ],
  { 'pyproject.toml': FileBox },
  [['readme', 'readme.md'], FileText],
  [['requirements-dev.txt', 'requirements.txt'], FileBox],
  [['security', 'security.md'], FileLock],
  [['settings.gradle', 'settings.gradle.kts'], FileCog],
  [
    ['tailwind.config.cjs', 'tailwind.config.js', 'tailwind.config.mjs', 'tailwind.config.ts'],
    FileSliders
  ],
  { todo: FileText },
  [
    [
      'tsconfig.json',
      'vite.config.js',
      'vite.config.mjs',
      'vite.config.ts',
      'vitest.config.js',
      'vitest.config.mjs',
      'vitest.config.ts'
    ],
    FileSliders
  ],
  { 'yarn.lock': FileBox }
)
