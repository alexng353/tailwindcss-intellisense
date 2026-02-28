import { CompletionItemKind, type CompletionItem } from 'vscode-languageserver'
import { formatColor } from './color'
import { naturalExpand } from './naturalExpand'

/**
 * Groups a flat classList into hierarchical CompletionItems based on dash-delimited
 * prefixes. Items sharing a common prefix are collapsed into a single "group" item
 * (kind: Module) that triggers re-suggestion on selection, enabling drill-down navigation.
 *
 * Grouping only activates at dash boundaries — when the user is mid-segment (e.g. "bg"
 * without trailing dash), all items are returned flat so VS Code's fuzzy matching works.
 */
export function groupClassItems(
  classList: [string, { color: any }][],
  typedPrefix: string,
  threshold: number,
  baseData: Record<string, any>,
  isBlocked?: (className: string) => boolean,
): { items: CompletionItem[]; hasGroups: boolean } {
  // If user is mid-segment (not at a dash boundary), return flat
  if (typedPrefix !== '' && !typedPrefix.endsWith('-')) {
    return {
      items: buildFlatItems(classList, isBlocked),
      hasGroups: false,
    }
  }

  let groups = new Map<
    string,
    { firstIndex: number; entries: [number, string, { color: any }][] }
  >()
  let leafItems: CompletionItem[] = []
  let hasGroups = false

  for (let i = 0; i < classList.length; i++) {
    let [className, meta] = classList[i]

    if (isBlocked?.(className)) continue
    if (!className.startsWith(typedPrefix)) continue

    let remainder = className.slice(typedPrefix.length)
    let nextDash = findNextDash(remainder)

    if (nextDash === -1) {
      // Leaf item — no more dash segments
      let kind = meta.color ? CompletionItemKind.Color : CompletionItemKind.Constant
      let documentation: string | undefined

      if (meta.color && typeof meta.color !== 'string') {
        documentation = formatColor(meta.color)
      }

      leafItems.push({
        label: className,
        kind,
        ...(documentation ? { documentation } : {}),
        sortText: naturalExpand(i, classList.length),
      })
    } else {
      let segment = remainder.slice(0, nextDash)
      let groupKey = typedPrefix + segment + '-'

      let group = groups.get(groupKey)
      if (!group) {
        group = { firstIndex: i, entries: [] }
        groups.set(groupKey, group)
      }
      group.entries.push([i, className, meta])
    }
  }

  let items: CompletionItem[] = [...leafItems]

  for (let [groupKey, group] of groups) {
    if (group.entries.length < threshold) {
      // Below threshold — emit individually
      for (let [origIndex, className, meta] of group.entries) {
        let kind = meta.color ? CompletionItemKind.Color : CompletionItemKind.Constant
        let documentation: string | undefined

        if (meta.color && typeof meta.color !== 'string') {
          documentation = formatColor(meta.color)
        }

        items.push({
          label: className,
          kind,
          ...(documentation ? { documentation } : {}),
          sortText: naturalExpand(origIndex, classList.length),
        })
      }
    } else {
      // Group item
      hasGroups = true
      let suffixes = group.entries.map(([, name]) => name.slice(groupKey.length))
      let detail = suffixes.slice(0, 10).join(', ')
      if (suffixes.length > 10) detail += ', \u2026'

      items.push({
        label: groupKey,
        kind: 9 as CompletionItemKind, // Module
        detail,
        sortText: naturalExpand(group.firstIndex, classList.length),
        command: {
          title: '',
          command: 'editor.action.triggerSuggest',
        },
        data: { ...baseData, _type: 'classGroup' },
      })
    }
  }

  return { items, hasGroups }
}

function buildFlatItems(
  classList: [string, { color: any }][],
  isBlocked?: (className: string) => boolean,
): CompletionItem[] {
  let items: CompletionItem[] = []

  for (let i = 0; i < classList.length; i++) {
    let [className, meta] = classList[i]

    if (isBlocked?.(className)) continue

    let kind = meta.color ? CompletionItemKind.Color : CompletionItemKind.Constant
    let documentation: string | undefined

    if (meta.color && typeof meta.color !== 'string') {
      documentation = formatColor(meta.color)
    }

    items.push({
      label: className,
      kind,
      ...(documentation ? { documentation } : {}),
      sortText: naturalExpand(i, classList.length),
    })
  }

  return items
}

/**
 * Find the index of the next dash in remainder, skipping dashes inside `[...]` brackets
 * (which are used for arbitrary values like `bg-[#fff]`).
 */
function findNextDash(remainder: string): number {
  let bracketDepth = 0

  for (let i = 0; i < remainder.length; i++) {
    if (remainder[i] === '[') bracketDepth++
    else if (remainder[i] === ']') bracketDepth--
    else if (remainder[i] === '-' && bracketDepth === 0) return i
  }

  return -1
}
