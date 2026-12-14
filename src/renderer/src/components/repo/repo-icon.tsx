import React from 'react'
import {
  Bot,
  Box,
  Braces,
  Briefcase,
  Building2,
  Code2,
  Cpu,
  Database,
  Folder,
  Gauge,
  Globe,
  Layers,
  Package,
  Palette,
  Rocket,
  Server,
  // `Shapes` is lucide-react's own export name; exempted in config/oxlint-anti-slop.json.
  Shapes,
  Sparkles,
  SquareTerminal,
  Wrench,
  type LucideIcon
} from 'lucide-react'
import type { RepoIcon } from '../../../../shared/repository/appearance/repo-icon'
import { cn } from '@/lib/class-names'
import { softMarkColors } from '../../../../shared/repository/appearance/repo-badge-color'
import { monogramFontScale } from '../../../../shared/repository/appearance/repo-monogram'
import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'

function iconOption<Icon extends LucideIcon>(name: string, label: string, icon: Icon) {
  return { name, label, icon }
}

export const getRepoLucideIconOptions = createLocalizedCatalog(() => [
  iconOption('Folder', translate('auto.components.repo.repo.icon.bed2674f9d', 'Folder'), Folder),
  iconOption('Code2', translate('auto.components.repo.repo.icon.65b437c381', 'Code'), Code2),
  iconOption(
    'SquareTerminal',
    translate('auto.components.repo.repo.icon.3eba7387ab', 'Terminal'),
    SquareTerminal
  ),
  iconOption('Bot', translate('auto.components.repo.repo.icon.07012dc113', 'Agent'), Bot),
  iconOption('Package', translate('auto.components.repo.repo.icon.787490e9bd', 'Package'), Package),
  iconOption(
    'Database',
    translate('auto.components.repo.repo.icon.477b28c948', 'Database'),
    Database
  ),
  iconOption('Globe', translate('auto.components.repo.repo.icon.3c5a593bc8', 'Web'), Globe),
  iconOption('Server', translate('auto.components.repo.repo.icon.d37b4e2641', 'Server'), Server),
  iconOption('Cpu', translate('auto.components.repo.repo.icon.b5fac337aa', 'Compute'), Cpu),
  iconOption('Layers', translate('auto.components.repo.repo.icon.70bef15d40', 'Layers'), Layers),
  iconOption('Braces', translate('auto.components.repo.repo.icon.31826b712e', 'API'), Braces),
  iconOption('Rocket', translate('auto.components.repo.repo.icon.ecf63ec3ef', 'Launch'), Rocket),
  iconOption('Wrench', translate('auto.components.repo.repo.icon.febfbe0cd5', 'Tools'), Wrench),
  iconOption(
    'Briefcase',
    translate('auto.components.repo.repo.icon.4ab9433660', 'Work'),
    Briefcase
  ),
  iconOption(
    'Building2',
    translate('auto.components.repo.repo.icon.c4fd14299d', 'Company'),
    Building2
  ),
  iconOption('Palette', translate('auto.components.repo.repo.icon.d202c659a3', 'Design'), Palette),
  iconOption('Gauge', translate('auto.components.repo.repo.icon.137bdb1856', 'Metrics'), Gauge),
  iconOption('Sparkles', translate('auto.components.repo.repo.icon.b1b8d99fc4', 'AI'), Sparkles),
  iconOption('Shapes', translate('auto.components.repo.repo.icon.857977b901', 'Shapes'), Shapes),
  iconOption('Box', translate('auto.components.repo.repo.icon.0ad395d475', 'Box'), Box)
])

export function getRepoLucideIcon(name: string | null | undefined): LucideIcon {
  return getRepoLucideIconOptions().find((option) => option.name === name)?.icon ?? Folder
}

export function RepoIconGlyph({
  repoIcon,
  className,
  iconClassName,
  color
}: {
  repoIcon: RepoIcon | null | undefined
  className?: string
  iconClassName?: string
  color?: string
}): React.JSX.Element {
  const imageSrc = repoIcon?.type === 'image' ? repoIcon.src : null
  // Private GHES avatars may require cookies; track failed URLs without hiding later replacement icons.
  const [failedImageSrc, setFailedImageSrc] = React.useState<string | null>(null)

  if (imageSrc !== null && failedImageSrc !== imageSrc) {
    return (
      <span className={cn('inline-flex items-center justify-center overflow-hidden', className)}>
        <img
          src={imageSrc}
          alt=""
          // Keep in step with MobileRepoIcon's radii.mark.
          className={cn('size-full rounded-[4px] object-contain', iconClassName)}
          draggable={false}
          onError={() => setFailedImageSrc(imageSrc)}
        />
      </span>
    )
  }

  if (repoIcon?.type === 'letters') {
    const light = softMarkColors(color, 'light')
    const dark = softMarkColors(color, 'dark')
    const markColors: React.CSSProperties & Record<`--mark-${string}`, string> = {
      '--mark-bg-light': light.background,
      '--mark-bg-dark': dark.background,
      '--mark-fg-light': light.foreground,
      '--mark-fg-dark': dark.foreground
    }
    return (
      <span
        className={cn(
          'inline-flex items-center justify-center overflow-hidden rounded-[22%] bg-(--mark-bg-light) font-semibold leading-none text-(--mark-fg-light) [container-type:size] dark:bg-(--mark-bg-dark) dark:text-(--mark-fg-dark)',
          className,
          iconClassName
        )}
        style={markColors}
        aria-hidden="true"
      >
        {/* Why: container units scale the letters with the mark, from 16px sidebar chips to 40px tiles. */}
        <span style={{ fontSize: `${(monogramFontScale(repoIcon.text) * 100).toFixed(1)}cqh` }}>
          {repoIcon.text}
        </span>
      </span>
    )
  }

  if (repoIcon?.type === 'emoji') {
    return (
      <span
        className={cn('inline-flex items-center justify-center leading-none', className)}
        aria-hidden="true"
      >
        <span className={cn('inline-flex items-center justify-center text-[0.9em]', iconClassName)}>
          {repoIcon.emoji}
        </span>
      </span>
    )
  }

  const Icon = getRepoLucideIcon(repoIcon?.type === 'lucide' ? repoIcon.name : 'Folder')
  return (
    <span className={cn('inline-flex items-center justify-center', className)}>
      {React.createElement(Icon, {
        className: iconClassName,
        style: color ? { color } : undefined
      })}
    </span>
  )
}
