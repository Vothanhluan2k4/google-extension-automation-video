import { useEffect, useState } from 'react';
import { RefreshCw, RotateCcw, Save, Search, X } from 'lucide-react';
import { api } from '../api';
import type { AppSettings, InspectResult, SelectorConfig } from '../types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function SettingsModal({ open, onClose, onToast }: SettingsModalProps) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [selectorsText, setSelectorsText] = useState('');
  const [inspectData, setInspectData] = useState<InspectResult | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    void Promise.all([api.getSettings(), api.getSelectors()]).then(
      ([st, sel]) => {
        setSettings(st);
        setSelectorsText(JSON.stringify(sel, null, 2));
      }
    );
  }, [open]);

  if (!open) return null;

  const handleSave = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      const parsedSel = JSON.parse(selectorsText) as SelectorConfig;
      await api.saveSettings(settings);
      await api.saveSelectors(parsedSel);
      onToast('Đã lưu cài đặt và cấu hình Selector.');
      onClose();
    } catch (err) {
      onToast(
        `Lỗi lưu cấu hình: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setSaving(false);
    }
  };

  const handleResetSelectors = async () => {
    const reset = await api.resetSelectors();
    setSelectorsText(JSON.stringify(reset, null, 2));
    onToast('Đã khôi phục bộ Selector mặc định.');
  };

  const handleInspect = async () => {
    setInspecting(true);
    try {
      const res = await api.inspectBrowser();
      setInspectData(res);
    } catch (err) {
      onToast(
        `Không thể quét DOM Flow: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setInspecting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#121622] border border-[#262E43] rounded-2xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 py-3.5 border-b border-[#22283A] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Cài đặt Trình duyệt & Bộ dò DOM Google Flow
            </h3>
            <p className="text-xs text-slate-400">
              Khi Google Flow cập nhật giao diện, hãy mở Chrome vào flow.google.com và bấm Quét DOM để lấy đúng selector.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#1E2538] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {settings && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2">
                <label className="block text-xs text-slate-400 mb-1">
                  Đường dẫn chrome.exe (để trống = tự động tìm)
                </label>
                <input
                  type="text"
                  value={settings.chromeExecutablePath}
                  onChange={(e) =>
                    setSettings({ ...settings, chromeExecutablePath: e.target.value })
                  }
                  placeholder="C:\Program Files\Google\Chrome\Application\chrome.exe"
                  className="w-full bg-[#171C2A] border border-[#262E43] rounded-lg px-3 py-1.5 text-xs font-mono text-slate-200"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Timeout tạo ảnh (ms)
                </label>
                <input
                  type="number"
                  value={settings.imageTimeoutMs}
                  onChange={(e) =>
                    setSettings({ ...settings, imageTimeoutMs: Number(e.target.value) })
                  }
                  className="w-full bg-[#171C2A] border border-[#262E43] rounded-lg px-3 py-1.5 text-xs font-mono text-slate-200"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Timeout tạo video (ms)
                </label>
                <input
                  type="number"
                  value={settings.videoTimeoutMs}
                  onChange={(e) =>
                    setSettings({ ...settings, videoTimeoutMs: Number(e.target.value) })
                  }
                  className="w-full bg-[#171C2A] border border-[#262E43] rounded-lg px-3 py-1.5 text-xs font-mono text-slate-200"
                />
              </div>
            </div>
          )}

          {/* DOM Inspector */}
          <div className="rounded-xl border border-[#22283A] bg-[#0E121B] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-200">
                  Flow DOM Inspector
                </div>
                <div className="text-[11px] text-slate-400">
                  Chụp màn hình và liệt kê các nút/ô nhập liệu đang hiển thị trên tab Flow Chrome.
                </div>
              </div>
              <button
                onClick={handleInspect}
                disabled={inspecting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
              >
                {inspecting ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                <span>Quét DOM Flow hiện tại</span>
              </button>
            </div>

            {inspectData && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-2">
                <div className="lg:col-span-5 space-y-1.5">
                  <div className="text-[11px] font-mono text-slate-400 truncate">
                    URL: {inspectData.status.currentUrl}
                  </div>
                  {inspectData.screenshotUrl && (
                    <img
                      src={`${inspectData.screenshotUrl}?t=${Date.now()}`}
                      alt="Flow Inspect"
                      className="rounded-lg border border-[#262E43] w-full object-contain max-h-64 bg-black"
                    />
                  )}
                </div>
                <div className="lg:col-span-7 max-h-64 overflow-y-auto border border-[#22283A] rounded-lg">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-[#161B2A] text-slate-400 sticky top-0">
                      <tr>
                        <th className="px-2.5 py-1.5">Tag/Text</th>
                        <th className="px-2.5 py-1.5">Suggested Selector</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1D2333]">
                      {inspectData.elements.map((el, idx) => (
                        <tr key={idx} className="hover:bg-[#161B2A]/50">
                          <td className="px-2.5 py-1.5 text-slate-300">
                            <span className="font-mono text-indigo-300">{el.tag}</span>{' '}
                            {el.text || el.ariaLabel || el.placeholder || ''}
                          </td>
                          <td className="px-2.5 py-1.5 font-mono text-emerald-300 break-all">
                            {el.suggestedSelector}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Selectors JSON editor */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-300">
                Cấu hình selectors.config.json (thử lần lượt từng selector trong mảng)
              </label>
              <button
                onClick={handleResetSelectors}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1A2030] hover:bg-[#232B40] border border-[#2C354D] text-[11px] text-slate-300 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Khôi phục mặc định</span>
              </button>
            </div>
            <textarea
              rows={12}
              value={selectorsText}
              onChange={(e) => setSelectorsText(e.target.value)}
              spellCheck={false}
              className="w-full bg-[#0A0D14] border border-[#262E43] rounded-xl p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#22283A] flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-[#1A2030] text-slate-300 text-xs cursor-pointer"
          >
            Đóng
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Đang lưu...' : 'Lưu cài đặt'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
