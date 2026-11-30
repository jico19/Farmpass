import { useState, useRef, useEffect } from "react";
import MainMap from "./MainMap";
import { useGetHogSurvey, useGetMaps, useGetHogSurveyPeriods, useGetTransportVolume } from '../../../../hooks/useMaps';
import { Loader2, X, PanelRightOpen } from "lucide-react";
import HogSurveyUploadModal from '../../../../components/HogSurveyUploadModal';
import useMapFilters from './useMapFilters';
import useMapInsights from './useMapInsights';
import MapToolbar from './MapToolbar';
import CensusStatusPanel from './CensusStatusPanel';
import AnimatedSheet from '../../../../components/motion/AnimatedSheet';

/** Map-first census workspace with a responsive details inspector. */
const AgriMapPage = () => {
    const mapRef = useRef(null);
    const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
    const [detailsOpen, setDetailsOpen] = useState(false);
    const [wideScreen, setWideScreen] = useState(() => window.matchMedia('(min-width: 1280px)').matches);
    const [tabletScreen, setTabletScreen] = useState(() => window.matchMedia('(min-width: 768px)').matches);

    useEffect(() => {
        const media = window.matchMedia('(min-width: 1280px)');
        const tablet = window.matchMedia('(min-width: 768px)');
        const update = () => setWideScreen(media.matches);
        const updateTablet = () => setTabletScreen(tablet.matches);
        media.addEventListener('change', update);
        tablet.addEventListener('change', updateTablet);
        return () => {
            media.removeEventListener('change', update);
            tablet.removeEventListener('change', updateTablet);
        };
    }, []);

    const { data: map, isError: mapError } = useGetMaps();
    const { data: periodMetadata } = useGetHogSurveyPeriods();
    const filters = useMapFilters(periodMetadata);
    const selectBarangay = (name) => {
        filters.setSelectedBarangay(name);
        if (name && !wideScreen) setDetailsOpen(true);
    };
    const displayFilters = { ...filters, setSelectedBarangay: selectBarangay };

    const {
        data: transportVolume = [],
        isFetching: transportLoading,
        isError: transportError,
    } = useGetTransportVolume(filters.selectedYear, filters.selectedQuarter);

    // Primary survey query (Target Year)
    const {
        data: survey,
        isFetching: surveyFetching,
        isPending: surveyLoading,
        isPlaceholderData: surveyPlaceholder,
        isError: surveyError,
    } = useGetHogSurvey(filters.selectedYear, filters.selectedQuarter);

    // Baseline survey query (Active when Compare Mode is enabled)
    const {
        data: compareSurvey,
        isFetching: compareSurveyFetching,
        isPending: comparisonLoading,
        isPlaceholderData: comparisonPlaceholder,
        isError: comparisonError,
    } = useGetHogSurvey(filters.isCompareMode ? filters.baselineYear : null, filters.isCompareMode ? filters.selectedQuarter : null);

    const {
        comparisonStats,
        operationalTakeaway,
        secondaryTakeaway,
        topHotspots,
        topOutflows,
        topShifts,
        unreportedBarangays,
        totalPigs,
        isMapDataUpdating,
    } = useMapInsights({
        map,
        survey,
        compareSurvey,
        transportVolume,
        surveyFetching,
        compareSurveyFetching,
        filters,
    });

    const selectedRecord = filters.selectedBarangay
        ? (survey || []).find(row => row.barangay.toLowerCase() === filters.selectedBarangay.toLowerCase())
        : null;
    const selectedTransport = filters.selectedBarangay
        ? (transportVolume || []).find(row => row.barangay.toLowerCase() === filters.selectedBarangay.toLowerCase())
        : null;

    const details = (
        <CensusStatusPanel
            filters={displayFilters}
            totalPigs={totalPigs}
            isMapDataUpdating={isMapDataUpdating}
            surveyLoading={surveyLoading}
            surveyPlaceholder={surveyPlaceholder}
            surveyError={surveyError}
            comparisonLoading={comparisonLoading}
            comparisonPlaceholder={comparisonPlaceholder}
            comparisonError={comparisonError}
            transportLoading={transportLoading}
            transportError={transportError}
            operationalTakeaway={operationalTakeaway}
            secondaryTakeaway={secondaryTakeaway}
            comparisonStats={comparisonStats}
            survey={survey || []}
            compareSurvey={compareSurvey || []}
            topHotspots={topHotspots}
            topOutflows={topOutflows}
            topShifts={topShifts}
            unreportedBarangays={unreportedBarangays}
            transportVolume={transportVolume || []}
        />
    );

    const unavailableMessage = mapError ? 'Barangay boundaries could not be loaded. Refresh to try again.'
        : filters.activeMapLayer === 'transport'
            ? transportLoading ? 'Updating permit outflows…' : transportError ? 'Permit outflows could not be loaded. Refresh to try again.' : !transportVolume.length ? 'No transport figures available for this period.' : null
            : surveyError ? 'Census could not be loaded. Refresh to try again.'
                : isMapDataUpdating || surveyLoading || surveyPlaceholder ? 'Updating census…'
                    : filters.activeMapLayer === 'growth' && (comparisonLoading || comparisonPlaceholder || comparisonError)
                        ? comparisonError ? 'Comparison could not be loaded. Refresh to try again.' : 'Updating comparison…' : null;

    return (
        <div className="flex-1 min-w-0 p-3 md:p-4 lg:p-5 space-y-3 bg-stone-100 min-h-full font-sans">
            {/* Page actions and period filters */}
            <MapToolbar
                map={map}
                survey={survey || []}
                filters={displayFilters}
                onOpenUpload={() => setIsUploadModalOpen(true)}
            />

            {/* Map-first workspace */}
            <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
                <div className="flex min-w-0 flex-col bg-white rounded-xl border border-stone-200 relative h-[max(440px,66dvh)] xl:h-[max(520px,calc(100dvh-210px))] overflow-hidden shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-white px-2.5 py-2">
                        <div className="inline-flex flex-wrap gap-1 rounded-lg bg-stone-100 p-1" role="group" aria-label="Map layer">
                            {[
                                ['density', 'Population'],
                                ['transport', 'Permit outflows'],
                                ...(filters.isCompareMode ? [['growth', 'Population change']] : []),
                            ].map(([layer, label]) => (
                                <button
                                    key={layer}
                                    type="button"
                                    aria-pressed={filters.activeMapLayer === layer}
                                    onClick={() => filters.setActiveMapLayer(layer)}
                                    className={`min-h-10 rounded-md px-3 text-xs sm:text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                                        filters.activeMapLayer === layer
                                            ? 'bg-white text-green-700 shadow-xs'
                                            : 'text-stone-600 hover:text-stone-800'
                                    }`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>

                        <div className="flex items-center gap-2">
                            {isMapDataUpdating && (
                                <div role="status" className="inline-flex items-center gap-1.5 rounded-md bg-stone-100 px-2.5 py-1.5">
                                    <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none text-green-700" />
                                    <span className="text-xs font-semibold text-stone-700">
                                        Updating…
                                    </span>
                                </div>
                            )}
                            {!wideScreen && (
                                <button
                                    type="button"
                                    onClick={() => setDetailsOpen(true)}
                                    className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 text-sm font-semibold text-green-700 transition-colors hover:bg-green-50 focus-visible:outline-2 focus-visible:outline-green-700"
                                >
                                    <PanelRightOpen size={16} aria-hidden="true" /> View details
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Interactive Map */}
                    <MainMap
                        ref={mapRef}
                        mapData={map}
                        surveyData={survey}
                        activeFilters={filters.activeFilters}
                        toggleFilter={filters.toggleFilter}
                        onResetDensityFilters={filters.resetDensityFilters}
                        selectedBarangay={filters.selectedBarangay}
                        setSelectedBarangay={selectBarangay}
                        isCompareMode={filters.isCompareMode}
                        compareSurveyData={compareSurvey || []}
                        activeMapLayer={filters.activeMapLayer}
                        transportVolumeData={transportVolume}
                        unavailableMessage={unavailableMessage}
                    />

                    {/* Mobile / Tablet floating selection summary chip when details sheet is closed */}
                    {!wideScreen && filters.selectedBarangay && !detailsOpen && (
                        <div className="absolute bottom-[88px] inset-x-3 z-20 flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white p-2 pl-3.5 shadow-sm sm:inset-x-auto sm:left-1/2 sm:min-w-[300px] sm:max-w-[400px] sm:-translate-x-1/2">
                            <div className="min-w-0">
                                <p className="truncate text-sm font-bold text-stone-800">{filters.selectedBarangay}</p>
                                <p className="text-xs tabular-nums text-stone-600">
                                    {filters.activeMapLayer === 'transport'
                                        ? `${Number(selectedTransport?.total_transported || 0).toLocaleString()} shipped`
                                        : selectedRecord?.has_observations
                                            ? `${Number(selectedRecord.total_pigs || 0).toLocaleString()} pigs`
                                            : 'No observations'}
                                </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                                <button
                                    type="button"
                                    onClick={() => setDetailsOpen(true)}
                                    className="min-h-11 rounded-lg bg-green-700 px-3 text-xs font-bold text-white transition-colors hover:bg-green-600 focus-visible:outline-2 focus-visible:outline-green-700"
                                >
                                    Details
                                </button>
                                <button
                                    type="button"
                                    aria-label="Clear selected barangay"
                                    onClick={() => selectBarangay(null)}
                                    className="flex size-11 items-center justify-center rounded-lg text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-800 focus-visible:outline-2 focus-visible:outline-green-700"
                                >
                                    <X size={16} aria-hidden="true" />
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                {wideScreen && (
                    <aside aria-label="Census details" className="min-w-0 overflow-y-auto rounded-xl border border-stone-200 bg-white shadow-xs xl:h-[max(520px,calc(100dvh-210px))]">
                        {details}
                    </aside>
                )}

                <AnimatedSheet open={!wideScreen && detailsOpen} side={tabletScreen ? 'right' : 'bottom'} onDismiss={() => setDetailsOpen(false)}>
                    <div
                        aria-label={filters.selectedBarangay ? `${filters.selectedBarangay} details` : 'Sariaya overview'}
                        className="fixed inset-0 z-[2000] flex items-end justify-end bg-stone-900/40"
                        onClick={event => { if (event.target === event.currentTarget) setDetailsOpen(false); }}
                    >
                        <section className="max-h-[85dvh] w-full overflow-auto rounded-t-xl border border-stone-200 bg-white text-stone-800 md:h-full md:max-h-none md:w-[390px] md:rounded-none">
                            <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-stone-200 bg-white px-4 py-2">
                                <div className="min-w-0">
                                    <p className="text-[10px] font-semibold uppercase tracking-wider text-green-700">
                                        {filters.selectedBarangay ? 'Barangay details' : 'Municipal overview'}
                                    </p>
                                    <span className="block truncate text-sm font-bold text-stone-800">
                                        {filters.selectedBarangay || 'Sariaya'}
                                    </span>
                                </div>
                                <button type="button" autoFocus onClick={() => setDetailsOpen(false)} aria-label="Close details" className="flex size-11 shrink-0 items-center justify-center rounded-lg text-stone-600 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-green-700">
                                    <X size={20} aria-hidden="true" />
                                </button>
                            </div>
                            {details}
                        </section>
                    </div>
                </AnimatedSheet>
            </div>

            {/* Survey CSV Upload Modal */}
            <HogSurveyUploadModal
                isOpen={isUploadModalOpen}
                onClose={() => setIsUploadModalOpen(false)}
            />
        </div>
    );
};

export default AgriMapPage;
