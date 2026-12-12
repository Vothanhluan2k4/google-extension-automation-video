import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
} from 'lucide-react';
import {
  GEMINI_MODELS,
  fetchAvailableGeminiModels,
  testGeminiApiKey,
  type GeminiModelOption,
} from '../../shared/gemini-planner';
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
  TestAttachmentResponse,
} from '../../shared/types';
import {
  openOrFocusFlowTab,
  queryFlowTab,
  testFlowImageAttachment,
} from '../orchestrator';

interface SettingsTabProps {
  activeProjectId?: string;
  onToast: (msg: string) => void;
  onSettingsSaved?: (settings: AppSettings) => void;
}

export function SettingsTab({
  activeProjectId,
  onToast,
  onSettingsSaved,
}: SettingsTabProps) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [selectorsText, setSelectorsText] = useState('');
  const [inspectRes, setInspectRes] = useState<InspectDomResponse | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [testingAttach, setTestingAttach] = useState(false);
  const [attachRes, setAttachRes] = useState<TestAttachmentResponse | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelOptions, setModelOptions] = useState<GeminiModelOption[]>(GEMINI_MODELS);
  const [keyTestResult, setKeyTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    void Promise.all([loadSettings(), loadSelectors()]).then(([st, sel]) => {
      setSettings(st);
      if (st.geminiModel && !GEMINI_MODELS.some((m) => m.id === st.geminiModel)) {
        setModelOptions((prev) =>
          prev.some((m) => m.id === st.geminiModel)
            ? prev
            : [{ id: st.geminiModel, label: st.geminiModel }, ...prev]
        );
      }
      setSelectorsText(JSON.stringify(sel, null, 2));
    });
  }, []);

  const handleSave = async () => {
    if (!settings) return;
    try {
      const parsed = JSON.parse(selectorsText) as SelectorConfig;
      const saved = await saveSettings(settings);
      setSettings(saved);
      await saveSelectors(parsed);
      onSettingsSaved?.(saved);
      onToast('Đã lưu cài đặt và bộ Selector.');
    } catch (err) {
      onToast(
        `Lỗi JSON Selector: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleSaveGeminiOnly = async () => {
    if (!settings) return;
    const saved = await saveSettings({
      geminiApiKey: settings.geminiApiKey.trim(),
      geminiModel: settings.geminiModel,
    });
    setSettings(saved);
    onSettingsSaved?.(saved);
    onToast('Đã lưu Gemini API Key.');
  };

  const handleTestGeminiKey = async () => {
    if (!settings) return;
    setTestingKey(true);
    setKeyTestResult(null);
    try {
      const res = await testGeminiApiKey(
        settings.geminiApiKey,
        settings.geminiModel
      );
      if (res.ok && res.resolvedModel && res.resolvedModel !== settings.geminiModel) {
        const updated = await saveSettings({ geminiModel: res.resolvedModel });
        setSettings(updated);
        setModelOptions((prev) =>
          prev.some((m) => m.id === res.resolvedModel)
            ? prev
            : [{ id: res.resolvedModel!, label: res.resolvedModel! }, ...prev]
        );
        onSettingsSaved?.(updated);
      }
      setKeyTestResult(res);
    } finally {
      setTestingKey(false);
    }
  };

  const handleLoadModels = async () => {
    if (!settings) return;
    setLoadingModels(true);
    try {
      const list = await fetchAvailableGeminiModels(settings.geminiApiKey);
      setModelOptions(list);
      if (!list.some((m) => m.id === settings.geminiModel)) {
        const nextModel = list[0].id;
        const updated = await saveSettings({ geminiModel: nextModel });
        setSettings(updated);
        onSettingsSaved?.(updated);
      }
      onToast(`Đã tải ${list.length} model Gemini khả dụng.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingModels(false);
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

  const handleTestAttach = async () => {
    setTestingAttach(true);
    setAttachRes(null);
    try {
      const res = await testFlowImageAttachment(activeProjectId);
      setAttachRes(res);
    } finally {
      setTestingAttach(false);
    }
  };

  return (
    <div className="p-3.5 space-y-4">
      {settings && (
        <section className="rounded-xl border border-indigo-500/30 bg-[#111626] p-3 space-y-2.5">
          <div className="flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
            <span className="text-xs font-semibold text-white">
              Gemini AI API Key
            </span>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              API Key (AIza...)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type={showKey ? 'text' : 'password'}
                value={settings.geminiApiKey}
                onChange={(e) => {
                  setKeyTestResult(null);
                  setSettings({ ...settings, geminiApiKey: e.target.value });
                }}
                placeholder="Dán Gemini API Key (AIza...)"
                className="flex-1 bg-[#0B0E17] border border-[#262E43] rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                title={showKey ? 'Ẩn API Key' : 'Hiện API Key'}
                className="p-1.5 rounded-lg bg-[#181E2F] border border-[#262E43] text-slate-300 hover:text-white cursor-pointer"
              >
                {showKey ? (
                  <EyeOff className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] text-slate-400">Model Gemini</label>
              <button
                type="button"
                onClick={() => void handleLoadModels()}
                disabled={loadingModels || !settings.geminiApiKey.trim()}
                className="inline-flex items-center gap-1 text-[10px] text-indigo-300 hover:text-indigo-200 disabled:opacity-40 cursor-pointer"
              >
                <RefreshCw
                  className={`w-2.5 h-2.5 ${loadingModels ? 'animate-spin' : ''}`}
                />
                <span>Tải DS model</span>
              </button>
            </div>
            <select
              value={settings.geminiModel}
              onChange={(e) =>
                setSettings({ ...settings, geminiModel: e.target.value })
              }
              className="w-full bg-[#0B0E17] border border-[#262E43] rounded-lg px-2 py-1.5 text-xs text-slate-100"
            >
              {modelOptions.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleTestGeminiKey()}
              disabled={testingKey || !settings.geminiApiKey.trim()}
              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1A2032] hover:bg-[#232B42] border border-[#2C354D] disabled:opacity-50 text-slate-200 text-[11px] font-medium cursor-pointer"
            >
              {testingKey ? (
                <RefreshCw className="w-3 h-3 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              )}
              <span>Kiểm tra Key</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSaveGeminiOnly()}
              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-medium cursor-pointer"
            >
              <Save className="w-3 h-3" />
              <span>Lưu Key</span>
            </button>
          </div>

          {keyTestResult && (
            <div
              className={`text-[11px] rounded-lg px-2.5 py-1.5 border ${
                keyTestResult.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}
            >
              {keyTestResult.message}
            </div>
          )}

          <p className="text-[10px] text-slate-400">
            Lấy API Key tại{' '}
            <span className="font-mono text-indigo-300">
              aistudio.google.com/apikey
            </span>
            . Key chỉ lưu cục bộ trên Chrome.
          </p>
        </section>
      )}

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
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleTestAttach()}
              disabled={testingAttach}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#1A2032] hover:bg-[#242D46] border border-indigo-500/40 disabled:opacity-50 text-indigo-200 text-[11px] font-medium cursor-pointer"
            >
              {testingAttach ? (
                <RefreshCw className="w-3 h-3 animate-spin" />
              ) : (
                <Paperclip className="w-3 h-3" />
              )}
              <span>Thử gắn ảnh</span>
            </button>
            <button
              type="button"
              onClick={() => void handleInspect()}
              disabled={inspecting}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[11px] font-medium cursor-pointer"
            >
              {inspecting ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              <span>Quét DOM</span>
            </button>
          </div>
        </div>

        {attachRes && (
          <div
            className={`rounded-lg px-2.5 py-2 border text-[11px] space-y-1 ${
              attachRes.ok
                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
            }`}
          >
            <div>{attachRes.message}</div>
            {attachRes.logs.length > 0 && (
              <div className="text-[10px] font-mono text-slate-300/80 space-y-0.5 max-h-24 overflow-y-auto pt-1 border-t border-white/10">
                {attachRes.logs.map((l, idx) => (
                  <div key={idx}>{l}</div>
                ))}
              </div>
            )}
          </div>
        )}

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
