import React from 'react'
import type { Editor } from '@tiptap/react'
import {
  ChevronRight,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  ImageIcon,
  Link as LinkIcon,
  List,
  ListOrdered,
  ListTodo,
  MoreHorizontal,
  Pilcrow,
  Quote
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { RichMarkdownToolbarButton } from './RichMarkdownToolbarButton'
import { useTranslate } from '@/i18n/use-translate'
import { insertToggle } from './rich-markdown-slash-command-primitives'

type RichMarkdownToolbarProps = {
  editor: Editor | null
  onToggleLink: () => void
  onImagePick: () => void
}

function Separator(): React.JSX.Element {
  return <div className="rich-markdown-toolbar-separator" />
}

function RichMarkdownMoreBlocksMenu({ editor }: { editor: Editor | null }): React.JSX.Element {
  const t = useTranslate()
  const label = t('auto.components.editor.RichMarkdownToolbar.91a843fb43', 'More blocks')

  return (
    <DropdownMenu>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="rich-markdown-toolbar-button"
                aria-label={label}
                onMouseDown={(event) => event.preventDefault()}
              >
                <MoreHorizontal className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            {label}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <DropdownMenuContent align="end" side="bottom">
        <DropdownMenuLabel>
          {t('auto.components.editor.RichMarkdownToolbar.2cd9e0bbb3', 'Headings')}
        </DropdownMenuLabel>
        <DropdownMenuItem
          onSelect={() => editor?.chain().focus().toggleHeading({ level: 4 }).run()}
        >
          <Heading4 className="size-3.5" />
          {t('auto.components.editor.RichMarkdownToolbar.b05e14620d', 'Heading 4')}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => editor?.chain().focus().toggleHeading({ level: 5 }).run()}
        >
          <Heading5 className="size-3.5" />
          {t('auto.components.editor.RichMarkdownToolbar.6bbf827ef5', 'Heading 5')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => (editor ? insertToggle(editor) : undefined)}>
          <ChevronRight className="size-3.5" />
          {t('auto.components.editor.RichMarkdownToolbar.d1bbf9a835', 'Collapsible section')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function toolbarButton(
  label: string,
  icon: React.ReactNode,
  onClick: () => void
): React.JSX.Element {
  return (
    <RichMarkdownToolbarButton active={false} label={label} onClick={onClick}>
      {icon}
    </RichMarkdownToolbarButton>
  )
}

export function RichMarkdownToolbar({
  editor,
  onToggleLink,
  onImagePick
}: RichMarkdownToolbarProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="rich-markdown-editor-toolbar">
      {toolbarButton(
        t('auto.components.editor.RichMarkdownToolbar.b462641ed2', 'Body text'),
        <Pilcrow className="size-3.5" />,
        () => editor?.chain().focus().setParagraph().run()
      )}
      {toolbarButton(
        t('auto.components.editor.RichMarkdownToolbar.abb5100a3d', 'Heading 1'),
        <Heading1 className="size-3.5" />,
        () => editor?.chain().focus().toggleHeading({ level: 1 }).run()
      )}
      {toolbarButton(
        t('auto.components.editor.RichMarkdownToolbar.d34a2021c8', 'Heading 2'),
        <Heading2 className="size-3.5" />,
        () => editor?.chain().focus().toggleHeading({ level: 2 }).run()
      )}
      {toolbarButton(
        t('auto.components.editor.RichMarkdownToolbar.cf5817d827', 'Heading 3'),
        <Heading3 className="size-3.5" />,
        () => editor?.chain().focus().toggleHeading({ level: 3 }).run()
      )}
      <Separator />
      {toolbarButton(t('auto.components.editor.RichMarkdownToolbar.4f9e789fe0', 'Bold'), 'B', () =>
        editor?.chain().focus().toggleBold().run()
      )}
      {toolbarButton(
        t('auto.components.editor.RichMarkdownToolbar.6b4ccf9493', 'Italic'),
        'I',
        () => editor?.chain().focus().toggleItalic().run()
      )}
      {toolbarButton(
        t('auto.components.editor.RichMarkdownToolbar.0bea19a988', 'Strike'),
        'S',
        () => editor?.chain().focus().toggleStrike().run()
      )}
      <Separator />
      {toolbarButton(
        t('auto.components.editor.RichMarkdownToolbar.5d1539e5a9', 'Bullet list'),
        <List className="size-3.5" />,
        () => editor?.chain().focus().toggleBulletList().run()
      )}
      {toolbarButton(
        t('auto.components.editor.RichMarkdownToolbar.31630ed66e', 'Numbered list'),
        <ListOrdered className="size-3.5" />,
        () => editor?.chain().focus().toggleOrderedList().run()
      )}
      {toolbarButton(
        t('auto.components.editor.RichMarkdownToolbar.f97031be09', 'Checklist'),
        <ListTodo className="size-3.5" />,
        () => editor?.chain().focus().toggleTaskList().run()
      )}
      <Separator />
      {toolbarButton(
        t('auto.components.editor.RichMarkdownToolbar.f6a51cb9af', 'Quote'),
        <Quote className="size-3.5" />,
        () => editor?.chain().focus().toggleBlockquote().run()
      )}
      {toolbarButton(
        t('auto.components.editor.RichMarkdownToolbar.6d52624712', 'Link'),
        <LinkIcon className="size-3.5" />,
        onToggleLink
      )}
      {toolbarButton(
        t('auto.components.editor.RichMarkdownToolbar.e935c6b61e', 'Image'),
        <ImageIcon className="size-3.5" />,
        onImagePick
      )}
      <RichMarkdownMoreBlocksMenu editor={editor} />
    </div>
  )
}
