import React, { useState } from 'react';
import { ImagePlus, Plus, X } from 'lucide-react';
import { api } from '../api';
import type { Game, PlayStatus } from '../types';

interface AddGameModalProps {
  open: boolean;
  platforms: string[];
  onClose: () => void;
  onCreated: (game: Game) => void;
}

export const AddGameModal: React.FC<AddGameModalProps> = ({
  open,
  platforms,
  onClose,
  onCreated,
}) => {
  const [title, setTitle] = useState('');
  const [platform, setPlatform] = useState('PS5');
  const [hours, setHours] = useState('0');
  const [playStatus, setPlayStatus] = useState<PlayStatus>('playing');
  const [mode, setMode] = useState<'list' | 'pct'>('list');
  const [pct, setPct] = useState(0);
  const [trophiesText, setTrophiesText] = useState(
    '[x] Primeiro Passo | Concluiu o prólogo\n[ ] Chefe Secreto | Derrote o guardião opcional\n[ ] Troféu de Platina | Desbloqueie todos os troféus'
  );
  const [guideLink, setGuideLink] = useState('');
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Informe o nome do jogo.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const form = new FormData();
      form.append('title', title.trim());
      form.append('platform_label', platform);
      form.append('playtime_hours', String(parseFloat(hours.replace(',', '.')) || 0));
      form.append('play_status', playStatus);

      if (mode === 'pct') {
        form.append('manual_progress_pct', String(pct));
      } else {
        form.append('raw_achievements_lines', trophiesText);
      }

      if (guideLink.trim().startsWith('http')) {
        form.append('guide_links', guideLink.trim());
      } else if (guideLink.trim()) {
        form.append('personal_notes', guideLink.trim());
      }

      if (coverFile) {
        form.append('cover_file', coverFile);
      }

      const res = await api.createManualGame(form);
      setTitle('');
      setCoverFile(null);
      onCreated(res.game);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar jogo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-md p-4"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="w-full max-w-lg overflow-hidden rounded-3xl bg-[#111521]/95 backdrop-blur-3xl border border-white/15 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-white">Adicionar Jogo</h2>
            <p className="text-xs text-slate-400">
              PS5, Xbox, Nintendo Switch, Retro ou jogos fora da Steam
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[72vh] overflow-y-auto space-y-4 px-6 py-5">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Nome do Jogo *
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Bloodborne, Astro Bot, Zelda: Tears of the Kingdom..."
              className="w-full rounded-xl bg-white/[0.05] border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Plataforma
              </label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                className="w-full rounded-xl bg-[#171c2b] border border-white/10 px-3 py-2.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
              >
                {(platforms.length ? platforms : ['PS5', 'Xbox Series X|S', 'Nintendo Switch']).map(
                  (p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  )
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Status
              </label>
              <select
                value={playStatus}
                onChange={(e) => setPlayStatus(e.target.value as PlayStatus)}
                className="w-full rounded-xl bg-[#171c2b] border border-white/10 px-3 py-2.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
              >
                <option value="playing">Jogando</option>
                <option value="backlog">Na Fila</option>
                <option value="completed">Zerado</option>
                <option value="platinum">Platinado (100%)</option>
                <option value="dropped">Pausado</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Horas Jogadas
              </label>
              <input
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                placeholder="0.0"
                className="w-full rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>
          </div>

          {/* Upload opcional de capa */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Capa do Jogo (opcional — extrai a cor do tema automaticamente)
            </label>
            <label className="flex items-center justify-between rounded-xl bg-white/[0.04] hover:bg-white/[0.07] border border-dashed border-white/15 px-4 py-2.5 cursor-pointer transition">
              <span className="flex items-center gap-2 text-xs text-slate-300 truncate">
                <ImagePlus className="h-4 w-4 text-indigo-400 shrink-0" />
                {coverFile ? coverFile.name : 'Escolher imagem vertical (.jpg, .png, .webp)...'}
              </span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          {/* Modo de Conquistas */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-slate-300">
                Acompanhamento de Conquistas
              </label>
              <div className="flex rounded-lg bg-white/[0.05] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setMode('list')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    mode === 'list' ? 'bg-white/15 text-white font-medium' : 'text-slate-400'
                  }`}
                >
                  Lista de Troféus
                </button>
                <button
                  type="button"
                  onClick={() => setMode('pct')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    mode === 'pct' ? 'bg-white/15 text-white font-medium' : 'text-slate-400'
                  }`}
                >
                  Porcentagem (%)
                </button>
              </div>
            </div>

            {mode === 'pct' ? (
              <div className="rounded-xl bg-white/[0.04] border border-white/10 p-4">
                <div className="flex justify-between text-xs mb-2">
                  <span className="text-slate-400">Progresso concluído</span>
                  <span className="font-semibold text-white">{pct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={pct}
                  onChange={(e) => setPct(Number(e.target.value))}
                  className="w-full accent-indigo-500"
                />
              </div>
            ) : (
              <textarea
                rows={4}
                value={trophiesText}
                onChange={(e) => setTrophiesText(e.target.value)}
                className="w-full rounded-xl bg-white/[0.04] border border-white/10 p-3 text-xs text-slate-200 font-mono focus:border-indigo-400 focus:outline-none"
                placeholder="[x] Nome do Troféu | Descrição"
              />
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Link de Guia ou Nota Inicial (opcional)
            </label>
            <input
              value={guideLink}
              onChange={(e) => setGuideLink(e.target.value)}
              placeholder="https://psnprofiles.com/guides/..."
              className="w-full rounded-xl bg-white/[0.05] border border-white/10 px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
            />
          </div>

          {error && <p className="text-xs font-medium text-rose-400">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-white/10 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/10 transition"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white transition"
          >
            <Plus className="h-3.5 w-3.5" />
            {saving ? 'Salvando...' : 'Adicionar à Biblioteca'}
          </button>
        </div>
      </form>
    </div>
  );
};
