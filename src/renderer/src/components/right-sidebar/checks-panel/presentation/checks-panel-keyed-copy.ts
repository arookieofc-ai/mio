type LocalizedCopyField = { key: string; fallback: string }

export type ChecksPanelReviewCopy = {
  title: LocalizedCopyField
  body: LocalizedCopyField
}

export function checksPanelReviewCopy(
  titleKey: string,
  title: string,
  bodyKey: string,
  body: string
): ChecksPanelReviewCopy {
  return {
    title: { key: titleKey, fallback: title },
    body: { key: bodyKey, fallback: body }
  }
}
