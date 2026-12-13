import React, { useEffect, useState } from 'react'
import { AudioLines, CircleAlert, Film, Image, LoaderCircle, Plus } from 'lucide-react'
import BottomSheet from '../ui/BottomSheet'

// Keep upload and metadata effects in the parent strip alive while the phone sheet is closed.
// Only the thumbnail editor moves into the sheet. Tablets keep it in the input card.
export default function useReferencePicker({ phone, count, thumbnail, kind, uploading, error, onOpenLibrary }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!phone) setOpen(false)
  }, [phone])

  const openLibrary = () => {
    setOpen(false)
    onOpenLibrary?.()
  }
  const wrap = content => {
    if (!phone) return content
    const Icon = error ? CircleAlert : uploading ? LoaderCircle : !count ? Plus
      : kind === 'audio' ? AudioLines : kind === 'video' ? Film : Image
    const status = error ? '上传失败' : uploading ? '上传中' : ''
    const label = count ? `编辑参考素材，已添加 ${count} 项` : '添加参考素材'
    return (
      <>
        <button
          type="button"
          className={`mts-ref-trigger${error ? ' has-error' : ''}`}
          data-testid="mobile-reference-trigger"
          aria-label={status ? `${label}，${status}` : label}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          {thumbnail && !status
            ? <img src={thumbnail} alt="" />
            : <Icon size={20} className={uploading && !error ? 'mts-spin' : undefined} aria-hidden="true" />}
          <span aria-live="polite">{status || (count ? `参考 ${count}` : '参考')}</span>
        </button>
        <BottomSheet
          open={open}
          onClose={() => setOpen(false)}
          title="参考素材"
          subtitle={count ? `已添加 ${count} 项` : ''}
          height="auto"
          testId="mobile-reference-sheet"
          className="mts-reference-sheet"
        >
          {content}
        </BottomSheet>
      </>
    )
  }
  return { wrap, openLibrary }
}
