import { ArrowLeft, Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { FileExplorerRootSelect } from '../navigation/FileExplorerRootSelect'
import type { useFileExplorerRootNavigation } from '../navigation/use-file-explorer-root-navigation'

export function FileExplorerScopeNotice({
  navigation,
  folderWorkspace,
  disabled,
  searching,
  sparse
}: {
  navigation: ReturnType<typeof useFileExplorerRootNavigation>
  folderWorkspace: boolean
  disabled: boolean
  searching: boolean
  sparse: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const { options, choice, selectRoot, returnRoot } = navigation
  return (
    <div className="border-b border-border">
      <div className="flex min-h-8 min-w-0 items-center gap-1 px-2">
        {returnRoot && !searching && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={disabled}
                aria-label={t('fileExplorer.root.back', 'Back to {{path}}', {
                  path: returnRoot.label
                })}
                onClick={() => selectRoot(returnRoot.value)}
              >
                <ArrowLeft />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {t('fileExplorer.root.back', 'Back to {{path}}', { path: returnRoot.label })}
            </TooltipContent>
          </Tooltip>
        )}
        {options && !searching ? (
          <FileExplorerRootSelect
            options={options}
            value={choice}
            onValueChange={selectRoot}
            disabled={disabled}
            folderWorkspace={folderWorkspace}
          />
        ) : (
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {searching
              ? t('fileExplorer.root.searchScope', 'Search scope: workspace files')
              : t('fileExplorer.root.sparseStatus', 'Sparse checkout')}
          </span>
        )}
        {sparse && (
          <div className="ml-auto shrink-0">
            <Popover>
              <Tooltip>
                <TooltipTrigger asChild>
                  <PopoverTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t(
                        'fileExplorer.root.scopeDetails',
                        'About sparse checkout scope'
                      )}
                    >
                      <Info />
                    </Button>
                  </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent>
                  {t('fileExplorer.root.scopeDetails', 'About sparse checkout scope')}
                </TooltipContent>
              </Tooltip>
              <PopoverContent
                align="end"
                collisionPadding={8}
                className="w-72 max-w-[var(--radix-popover-content-available-width)]"
              >
                <div className="space-y-2 p-3 text-xs">
                  <p className="font-medium">
                    {t('fileExplorer.root.sparseStatus', 'Sparse checkout')}
                  </p>
                  <p>
                    {t(
                      'fileExplorer.root.scopeExplanation',
                      'The folder picker changes what you see, not which files are checked out. Repository root includes the checked-out root and ancestor files.'
                    )}
                  </p>
                  <p className="text-muted-foreground">
                    {t(
                      'fileExplorer.root.searchExplanation',
                      'Names filters the folder you are viewing. Contents searches across the workspace. Files omitted by sparse checkout are not searched.'
                    )}
                  </p>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        )}
      </div>
    </div>
  )
}
