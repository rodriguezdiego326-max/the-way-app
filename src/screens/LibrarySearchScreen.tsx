import { ownerSnapshotsEnabled } from '@/lib/ownerAskSnapshot';
import { useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import { X, Search, BookOpen, Landmark, Scroll, Users, Sparkles, Info, Filter } from 'lucide-react';
import { vibrate } from '@/lib/utils';
import ViewSources from '@/components/ViewSources';
import { LoadingState, ErrorState, EmptyState } from '@/components/States';
import { searchLibraryPreview } from '@/lib/libraryEngine';
import type { RAGAnswer, RetrievalResult, SourceType } from '@/lib/libraryTypes';

interface Props { onBack: () => void; }

const filterOptions: Array<{ value: SourceType | 'all'; label: string }> = [
  { value: 'all', label: 'All Sources' },
  { value: 'scripture', label: 'Scripture' },
  { value: 'confession', label: 'Confession' },
  { value: 'catechism', label: 'Catechism' },
  { value: 'historic_theologian', label: 'Historic Theology' },
  { value: 'modern_teacher', label: 'Modern Teaching' },
];

export default function LibrarySearchScreen({ onBack }: Props) {
  const {language,t}=useLanguage();
  const tr=(en:string,es:string)=>language==='es'?es:en;
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<RAGAnswer | null>(null);
  const [retrieval, setRetrieval] = useState<RetrievalResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [filter, setFilter] = useState<SourceType | 'all'>('all');
  function clearResults() {
    setResult(null);
    setRetrieval(null);
    setError(null);
  }

  async function handleSearch() {
    if (searching || !query.trim()) return;
    vibrate(10);
    setSearching(true);
    setError(null);
    setResult(null);
    setRetrieval(null);

    try {
      const { retrieval: matches, answer } = await searchLibraryPreview(query.trim(), filter);
      setRetrieval(matches);
      setResult(answer);
    } catch {
      setError(tr('We could not complete the search. Please try again.','No pudimos completar la búsqueda. Inténtalo de nuevo.'));
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="app-container bg-ink-950 bg-parchment h-[100dvh] min-h-0 flex flex-col overflow-hidden">
      <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
        <button type="button" onClick={onBack} className="btn-ghost" aria-label={tr("Close","Cerrar")}><X size={20} /></button>
        <p className="ui-label">{t('Library Search')}</p><span className="w-10" />
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 mt-4 pb-8 safe-bottom">
        <div className="animate-fade-in-up">
          <div className="flex items-start gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-gold-500/10 border border-gold-500/20 flex items-center justify-center shrink-0">
              <Search size={18} className="text-gold-300" />
            </div>
            <div>
              <h2 className="font-serif text-2xl text-ivory-50">{t('Library Search')}</h2>
              <p className="text-ivory-500 text-sm mt-1 leading-relaxed">{tr('App Owner preview. Search available theological source records; results may be incomplete.','Vista previa para el propietario. Busca registros de fuentes teológicas disponibles; los resultados pueden estar incompletos.')}</p>
            </div>
          </div>

          <div className="flex items-start gap-2 mb-4 px-3 py-2 rounded-xl bg-ink-800/40 border border-ink-700/30">
            <Info size={13} className="text-gold-400/60 shrink-0 mt-0.5" />
            <p className="text-ivory-500 text-xs leading-relaxed">{ownerSnapshotsEnabled ? tr('Search by exact title or topic tag. This preview shows verified references only. Publication rights require separate review.', 'Busca por título exacto o etiqueta temática. Solo se muestran referencias verificadas. Los permisos de publicación se revisan por separado.') : tr('Matches use verified passages or an exact title. A match does not establish permission for publication.', 'Los resultados se basan en pasajes verificados o un título exacto. Una coincidencia no otorga permiso de publicación.')}</p>
          </div>

          <div className="flex gap-2 mb-3">
            <input type="text" value={query} disabled={searching} onChange={(e) => { clearResults(); setQuery(e.target.value); }}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              aria-label={tr('Search theological sources','Buscar fuentes teológicas')} placeholder={tr('Search: justification, providence, covenant…','Buscar: justificación, providencia, pacto…')} className="input-field flex-1 text-sm" />
            <button onClick={() => { vibrate(5); setShowFilters(!showFilters); }} className="btn-secondary px-3" aria-label={tr('Filters','Filtros')} aria-expanded={showFilters}>
              <Filter size={16} />
            </button>
            <button onClick={handleSearch} disabled={!query.trim() || searching} className="btn-primary px-4 disabled:opacity-40" aria-label={tr("Search","Buscar")}>
              <Search size={16} />
            </button>
          </div>

          {showFilters && (
            <div className="premium-card p-3 mb-4 animate-fade-in">
              <p className="ui-label mb-2">{tr('Filter by source type', 'Filtrar por tipo de fuente')}</p>
              <div className="flex flex-wrap gap-1.5 mb-3">
                {filterOptions.map((f) => (
                  <button key={f.value} disabled={searching} aria-pressed={filter === f.value} onClick={() => { vibrate(4); clearResults(); setFilter(f.value); }}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-all no-tap-highlight ${
                      filter === f.value ? 'bg-gold-500/10 border-gold-500/40 text-ivory-50' : 'bg-ink-800/40 border-ink-700/40 text-ivory-400'
                    }`}>
                      {t(f.label)}
                    </button>
                ))}
              </div>
              <p className="text-ivory-400 text-xs">{tr('Only verified sources are included.', 'Solo se incluyen fuentes verificadas.')}</p>
            </div>
          )}

          {searching && <LoadingState message={tr('Searching verified sources…', 'Buscando fuentes verificadas…')} />}
          {error && <ErrorState message={error} onRetry={handleSearch} />}

          {result && !searching && !error && (
            <div className="animate-fade-in-up space-y-3">
              {result.is_development_mode && result.confidence === 'source_unavailable' && (
                <EmptyState message={tr('No verified match for this search and filter.', 'No hay coincidencias verificadas para esta búsqueda y este filtro.')} />
              )}

              {result.scripture_first && (
                <div className="premium-card p-4">
                  <div className="flex items-center gap-2 mb-2"><BookOpen size={15} className="text-gold-300" /><p className="text-sm text-ivory-100 font-medium">Scripture First</p></div>
                  <p className="text-ivory-300 text-sm leading-relaxed">{result.scripture_first}</p>
                </div>
              )}

              {result.confessional_witness && (
                <div className="premium-card p-4">
                  <div className="flex items-center gap-2 mb-2"><Scroll size={15} className="text-sage-400" /><p className="text-sm text-ivory-100 font-medium">Confessional Witness</p></div>
                  <p className="text-ivory-300 text-sm leading-relaxed">{result.confessional_witness}</p>
                </div>
              )}

              {result.historic_voices && (
                <div className="premium-card p-4">
                  <div className="flex items-center gap-2 mb-2"><Landmark size={15} className="text-sage-400" /><p className="text-sm text-ivory-100 font-medium">Historic Voices</p></div>
                  <p className="text-ivory-300 text-sm leading-relaxed">{result.historic_voices}</p>
                </div>
              )}

              {result.modern_teaching && (
                <div className="premium-card p-4">
                  <div className="flex items-center gap-2 mb-2"><Users size={15} className="text-ivory-400" /><p className="text-sm text-ivory-100 font-medium">Modern Teaching</p></div>
                  <p className="text-ivory-300 text-sm leading-relaxed">{result.modern_teaching}</p>
                </div>
              )}

              {/* Rejected sources (for transparency) */}
              {retrieval && retrieval.rejected_sources.length > 0 && (
                <div className="premium-card p-3 border-clay-500/20">
                  <p className="ui-label mb-1 text-clay-400">{tr('Excluded sources', 'Fuentes excluidas')}</p>
                  {retrieval.rejected_sources.map((r, i) => (
                    <p key={i} className="text-ivory-600 text-xs leading-relaxed">{tr('Unavailable or unverified source', 'Fuente no disponible o sin verificar')}</p>
                  ))}
                </div>
              )}

              {/* Sources */}
              {result.citations.length > 0 && (
                <div>
                  <div className="flex items-center gap-2 mb-2"><Sparkles size={14} className="text-gold-400" /><p className="ui-label">{tr('Sources', 'Fuentes')}</p></div>
                  <ViewSources citations={result.citations} confidence={result.confidence} />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
