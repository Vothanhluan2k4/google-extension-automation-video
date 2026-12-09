import { useEffect, useState } from 'react';
import { RefreshCw, RotateCcw, Save, Search } from 'lucide-react';
import {
  loadSelectors,
  loadSettings,
  resetSelectors,
  saveSelectors,
  saveSettings,
} from '../../shared/storage-db';
import type {
  AppSettings,
  InspectDomResponse,
  SelectorConfig,
} from '../../shared/types';
import { openOrFocusFlowTab, queryFlowTab } from '../orchestrator';

interface SettingsTabProps {
  onToast: (msg: string) => void;
}

export function SettingsTab({ onToast }: SettingsTabProps) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [selectorsText, setSelectorsText] = useState('');
  const [inspectRes, setInspectRes] = useState<InspectDomResponse | null>(null);
  const [inspecting, setInspecting] = useState(false);

  useEffect(() => {
    void Promise.all([loadSettings(), loadSelectors()]).then(([st, sel]) => {
      setSettings(st);
      setSelectorsText(JSON.stringify(sel, null, 2));
    });
  }, []);

  const handleSave = async () => {
    if (!settings) return;
    try {
      const parsed = JSON.parse(selectorsText) as SelectorConfig;
      await saveSettings(settings);
      await saveSelectors(parsed);
      onToast('Đã lưu cài đặt và bộ Selector.');
    } catch (err) {
      onToast(
        `Lỗi JSON Selector: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleReset = async () => {
    const def = await resetSelectors();
    setSelectorsText(JSON.stringify(def, null, 2));
    onToast('Đã khôi phục bộ Selector mặc định.');
  };

  const handleInspect = async () => {
    setInspecting(true);
    try {
      let tab = await queryFlowTab();
      if (!tab.found || tab.tabId === null) {
        tab = await openOrFocusFlowTab();
      }
      if (!tab.found || tab.tabId === null) {
        onToast('Không tìm thấy tab Flow.');
        return;
      }
      await chrome.runtime.sendMessage({
        type: 'BG_ENSURE_CONTENT_SCRIPT',
        tabId: tab.tabId,
      });
      const res = (await chrome.tabs.sendMessage(tab.tabId, {
        type: 'INSPECT_DOM',
      })) as InspectDomResponse;
      setInspectRes(res);
    } catch (err) {
      onToast(
        `Không thể quét DOM Flow: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setInspecting(false);
    }
  };

  return (
    <div className="p-3.5 space-y-4">
      {settings && (
        <section className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Timeout tạo ảnh (ms)
            </label>
            <input
              type="number"
              value={settings.imageTimeoutMs}
              onChange={(e) =>
                setSettings({ ...settings, imageTimeoutMs: Number(e.target.value) })
              }
              className="w-full bg-[#161B28] border border-[#262E43] rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-200"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Timeout tạo video (ms)
            </label>
            <input
              type="number"
              value={settings.videoTimeoutMs}
              onChange={(e) =>
                setSettings({ ...settings, videoTimeoutMs: Number(e.target.value) })
              }
              className="w-full bg-[#161B28] border border-[#262E43] rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-200"
            />
          </div>
        </section>
      )}

      {/* DOM Inspector */}
      <section className="rounded-xl border border-[#22283A] bg-[#10141F] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-white">Quét DOM tab Flow</div>
            <div className="text-[11px] text-slate-400">
              Liệt kê các nút/ô nhập trên tab flow.google.com để chỉnh selector.
            </div>
          </div>
          <button
            onClick={() => void handleInspect()}
            disabled={inspecting}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[11px] font-medium cursor-pointer shrink-0"
          >
            {inspecting ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            <span>Quét DOM</span>
          </button>
        </div>

        {inspectRes && (
          <div className="space-y-1.5">
            <div className="text-[10px] font-mono text-slate-400 truncate">
              {inspectRes.url}
            </div>
            <div className="max-h-48 overflow-y-auto border border-[#22283A] rounded-lg">
              <table className="w-full text-left text-[10px]">
                <thead className="bg-[#161B2A] text-slate-400 sticky top-0">
                  <tr>
                    <th className="px-2 py-1">Phần tử</th>
                    <th className="px-2 py-1">Selector gợi ý</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1D2333]">
                  {inspectRes.elements.map((el, i) => (
                    <tr key={i} className="hover:bg-[#161B2A]/60">
                      <td className="px-2 py-1 text-slate-300">
                        <span className="font-mono text-indigo-300">{el.tag}</span>{' '}
                        {el.text || el.ariaLabel || el.placeholder || ''}
                      </td>
                      <td className="px-2 py-1 font-mono text-emerald-300 break-all">
                        {el.suggestedSelector}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Selectors JSON */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-300">
            Selectors Config (JSON)
          </span>
          <button
            onClick={() => void handleReset()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1A2030] border border-[#2C354D] text-[10px] text-slate-300 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Mặc định</span>
          </button>
        </div>
        <textarea
          rows={11}
          value={selectorsText}
          onChange={(e) => setSelectorsText(e.target.value)}
          spellCheck={false}
          className="w-full bg-[#090B10] border border-[#262E43] rounded-lg p-2.5 text-[11px] font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
        />
        <button
          onClick={() => void handleSave()}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          <span>Lưu cài đặt</span>
        </button>
      </section>
    </div>
  );
}
