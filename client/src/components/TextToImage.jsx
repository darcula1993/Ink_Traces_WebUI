import React from 'react'
import { AtSign, Library, Save } from 'lucide-react'
import PromptMentionTextarea from './PromptMentionTextarea'

function TextToImage({
  prompt,
  setPrompt,
  mentionItems,
  onMentionSelect,
  filterMentionItems,
  isCharactersOnlyMention,
  onMentionBlur,
  onMentionKeyDown,
  onTriggerCharacterMention = null,
  isGenerating,
  onSavePrompt,
  mobile = false,
  onOpenPromptLibrary = null,
}) {
  if (mobile) {
    return (
      <div className="mobile-tool-card mobile-tool-prompt-card" data-testid="mobile-prompt-card">
        <div className="mobile-prompt-head">
          <div className="mobile-prompt-head-left">
            <span className="mobile-prompt-title">图片提示词</span>
            <span className="mobile-prompt-count">{prompt.length}</span>
          </div>
          <div className="mobile-prompt-head-actions">
            {onTriggerCharacterMention && (
              <button
                type="button"
                data-testid="tool-mention-character"
                aria-label="@角色卡"
                title="插入角色卡"
                onMouseDown={event => event.preventDefault()}
                onClick={onTriggerCharacterMention}
                disabled={isGenerating}
                className="mobile-prompt-quick-btn"
              >
                <AtSign size={13} aria-hidden="true" />
                <span>角色卡</span>
              </button>
            )}
            {onOpenPromptLibrary && (
              <button
                type="button"
                aria-label="打开提示词库"
                onClick={onOpenPromptLibrary}
                className="mobile-prompt-quick-btn"
              >
                <Library size={13} aria-hidden="true" />
                <span>词库</span>
              </button>
            )}
            <button
              type="button"
              aria-label="保存到提示词库"
              title="保存到提示词库"
              onClick={onSavePrompt}
              disabled={!prompt.trim() || isGenerating}
              className="mobile-prompt-quick-btn"
            >
              <Save size={13} aria-hidden="true" />
              <span>保存</span>
            </button>
          </div>
        </div>
        <PromptMentionTextarea
          aria-label="图片提示词"
          value={prompt}
          onValueChange={setPrompt}
          mentionItems={mentionItems}
          onMentionSelect={onMentionSelect}
          filterMentionItems={filterMentionItems}
          isCharactersOnlyMention={isCharactersOnlyMention}
          onBlur={onMentionBlur}
          onKeyDown={onMentionKeyDown}
          disabled={isGenerating}
          wrapperClassName="mobile-prompt-editor-wrap"
          className="mobile-prompt-textarea"
          spellCheck="true"
          placeholder="描述主体、场景、构图、光线与风格...（输入 @ 可引用参考图与角色卡）"
        />
      </div>
    )
  }

  return (
    <div className="flex-grow flex flex-col min-h-0 relative bg-transparent">
      <div className="prompt-pane-header flex h-11 shrink-0 items-center justify-between px-4">
        <span className="text-xs font-medium text-nexus-text-light">图片提示词</span>
        <div className="flex items-center gap-2">
          {onTriggerCharacterMention && (
            <button
              type="button"
              data-testid="tool-mention-character"
              aria-label="@角色卡"
              title="输入 @ 选择参考图或角色卡"
              onMouseDown={event => event.preventDefault()}
              onClick={onTriggerCharacterMention}
              disabled={isGenerating}
              className="tool-mention-char-btn"
            >
              <AtSign size={12} aria-hidden="true" />
              <span>角色卡</span>
            </button>
          )}
          <span className="font-mono text-xs text-nexus-muted">{prompt.length}</span>
        </div>
      </div>
      
      <div className="flex-grow min-h-0 relative overflow-hidden">
        <PromptMentionTextarea
          aria-label="图片提示词"
          value={prompt}
          onValueChange={setPrompt}
          mentionItems={mentionItems}
          onMentionSelect={onMentionSelect}
          filterMentionItems={filterMentionItems}
          isCharactersOnlyMention={isCharactersOnlyMention}
          onBlur={onMentionBlur}
          onKeyDown={onMentionKeyDown}
          disabled={isGenerating}
          wrapperClassName="absolute inset-0"
          className="absolute inset-0 resize-none overflow-y-auto whitespace-pre-wrap break-words bg-transparent px-4 py-4 text-sm leading-6 text-nexus-text-light outline-none custom-scrollbar placeholder:text-nexus-muted"
          spellCheck="true"
          placeholder="描述主体、场景、构图、光线与风格...（输入 @ 可引用参考图与角色卡）"
        />
      </div>

      <div className="absolute bottom-4 right-4">
        <button 
          type="button"
          aria-label="保存到提示词库"
          title="保存到提示词库"
          onClick={onSavePrompt}
          disabled={!prompt.trim() || isGenerating}
          className="btn btn-icon btn-outlined"
        >
          <Save size={16} />
        </button>
      </div>
    </div>
  )
}

export default TextToImage
