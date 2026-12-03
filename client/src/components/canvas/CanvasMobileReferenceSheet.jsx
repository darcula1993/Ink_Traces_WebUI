import React from 'react'
import { Check, Film, Image, Images, Music, Upload } from 'lucide-react'
import BottomSheet from '../ui/BottomSheet'

const KIND_ICON = { image: Image, video: Film, audio: Music }

// MOB-M4-CANVAS-20261203 (scheme A §5): phones do not drag wires. 添加参考 picks a source from the canvas (a node with a
// result) or from the library; a canvas pick creates the same edge as a desktop drag (appended, so its position is
// the reference number; keyframe mode still reads 1st = 首帧, 2nd = 尾帧). Nothing is generated.
export default function CanvasMobileReferenceSheet({
  open,
  target,
  candidates = [],
  referenceCount = 0,
  keyframe = false,
  disabled = false,
  onPickNode,
  onLibrary,
  onUpload,
  onClose,
}) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="添加参考"
      subtitle={target ? `接入「${target.title || '节点'}」· 已有 ${referenceCount} 个参考` : ''}
      height="half"
      testId="mobile-canvas-reference-sheet"
      className="canvas-studio cv-mobile-sheet"
    >
      <p className="cv-mobile-ref-note">
        新参考排在最后，顺序即参考编号{keyframe ? '；首尾帧：第 1 张为首帧，第 2 张为尾帧' : ''}。只建立连线，不会自动生成。
      </p>
      <div className="cv-mobile-action-list">
        <button type="button" className="cv-mobile-action-row" data-testid="mobile-ref-library" disabled={disabled} onClick={onLibrary}>
          <Images size={16} aria-hidden="true" />
          <span>从素材库选择</span>
        </button>
        <button type="button" className="cv-mobile-action-row" disabled={disabled} onClick={onUpload}>
          <Upload size={16} aria-hidden="true" />
          <span>上传本地/相册</span>
        </button>
      </div>
      <h3 className="cv-mobile-ref-heading">画布节点</h3>
      {candidates.length === 0 ? (
        <p className="cv-mobile-ref-empty" data-testid="mobile-ref-nodes-empty">画布上还没有其他带结果的节点。</p>
      ) : (
        <ul className="cv-mobile-ref-list" data-testid="mobile-ref-node-list">
          {candidates.map(item => {
            const Icon = KIND_ICON[item.kind] || Image
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className={`cv-mobile-ref-row ${item.linked ? 'is-linked' : ''}`}
                  data-testid={`mobile-ref-node-${item.id}`}
                  disabled={disabled || item.disabled}
                  aria-label={`${item.title}（${item.kindText}）${item.linked ? '，已接入' : item.reason ? `，不可接入：${item.reason}` : ''}`}
                  onClick={() => onPickNode?.(item.id)}
                >
                  <span className={`cv-mobile-ref-kind is-kind-${item.kind}`} aria-hidden="true"><Icon size={16} /></span>
                  <span className="cv-mobile-ref-text">
                    <strong>{item.title}</strong>
                    <small>{item.linked ? '已接入' : item.reason || item.kindText}</small>
                  </span>
                  {item.linked && <Check size={16} aria-hidden="true" />}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </BottomSheet>
  )
}
