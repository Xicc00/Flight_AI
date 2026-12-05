import React, { useEffect, useState } from 'react';
import { Code2, Copy, Download, FileText, Terminal, X } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';

interface ExportModalProps {
  expId: number | null;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({ expId, onClose }) => {
  const { showToast, lang } = useApp();
  const [tab, setTab] = useState<'markdown' | 'sdk_json' | 'js_snippet'>('markdown');
  const [data, setData] = useState<{
    exp_code: string;
    markdown: string;
    sdk_json: string;
    js_snippet: string;
  } | null>(null);

  useEffect(() => {
    if (expId == null) return;
    setData(null);
    apiFetch(`/api/experiments/${expId}/export`)
      .then(setData)
      .catch(() => showToast('Failed to load export artifacts'));
  }, [expId, showToast]);

  if (expId == null) return null;
  const zh = lang === 'zh';

  const currentContent = data ? data[tab] : 'Loading…';

  const handleCopy = () => {
    if (!data) return;
    navigator.clipboard.writeText(currentContent).then(() => {
      showToast(zh ? '已复制到剪贴板' : 'Copied to clipboard');
    });
  };

  const handleDownload = () => {
    if (!data) return;
    const ext = tab === 'markdown' ? 'md' : tab === 'sdk_json' ? 'json' : 'js';
    const blob = new Blob([currentContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data.exp_code}_${tab}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-md">
      <div
        className="w-full max-w-3xl rounded-2xl border shadow-2xl p-6"
        style={{ backgroundColor: 'var(--surface-solid)', borderColor: 'var(--line-strong)' }}
      >
        <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--line)' }}>
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              {zh ? '实验交付与工程集成包' : 'Experiment Handoff & Engineering SDK'}
            </span>
            <h2 className="font-display text-lg font-semibold">
              {data?.exp_code || 'EXP'} — {zh ? '简报与分流代码导出' : 'Brief & Feature-Flag Integration'}
            </h2>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('markdown')}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer"
            style={{
              borderColor: tab === 'markdown' ? 'var(--accent)' : 'var(--line)',
              backgroundColor: tab === 'markdown' ? 'var(--accent-soft)' : 'var(--surface)',
              color: tab === 'markdown' ? 'var(--accent)' : 'var(--ink)',
            }}
          >
            <FileText className="w-3.5 h-3.5" />
            {zh ? 'Markdown 评审简报 (Jira/Notion)' : 'Markdown Executive Brief'}
          </button>
          <button
            type="button"
            onClick={() => setTab('sdk_json')}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer"
            style={{
              borderColor: tab === 'sdk_json' ? 'var(--accent)' : 'var(--line)',
              backgroundColor: tab === 'sdk_json' ? 'var(--accent-soft)' : 'var(--surface)',
              color: tab === 'sdk_json' ? 'var(--accent)' : 'var(--ink)',
            }}
          >
            <Code2 className="w-3.5 h-3.5" />
            {zh ? 'Feature Flag 配置 JSON' : 'Feature Flag Config (.JSON)'}
          </button>
          <button
            type="button"
            onClick={() => setTab('js_snippet')}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer"
            style={{
              borderColor: tab === 'js_snippet' ? 'var(--accent)' : 'var(--line)',
              backgroundColor: tab === 'js_snippet' ? 'var(--accent-soft)' : 'var(--surface)',
              color: tab === 'js_snippet' ? 'var(--accent)' : 'var(--ink)',
            }}
          >
            <Terminal className="w-3.5 h-3.5" />
            {zh ? '前端 50/50 哈希分流 SDK (JS)' : 'Deterministic 50/50 Bucketing SDK (.JS)'}
          </button>
        </div>

        <pre
          className="mt-3 max-h-[380px] overflow-auto rounded-xl border p-4 text-xs font-num whitespace-pre-wrap"
          style={{ borderColor: 'var(--line)', backgroundColor: 'var(--paper)' }}
        >
          {currentContent}
        </pre>

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold cursor-pointer"
            style={{ borderColor: 'var(--line)' }}
          >
            <Download className="w-3.5 h-3.5" />
            {zh ? '下载文件' : 'Download File'}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <Copy className="w-3.5 h-3.5" />
            {zh ? '一键复制内容' : 'Copy to Clipboard'}
          </button>
        </div>
      </div>
    </div>
  );
};
