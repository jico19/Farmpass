import { useState, useRef, useEffect } from "react";
import MainMap from "./MainMap";
import { useGetHogSurvey, useGetMaps, useGetHogSurveyPeriods, useGetTransportVolume, useGetBarangayDirectory, useCompareYears } from '../../../../hooks/useMaps';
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
    const { data: periodMetadata, isPending: periodsLoading, isError: periodsError } = useGetHogSurveyPeriods();
    const filters = useMapFilters(periodMetadata);
    const hasSurveyPeriods = Boolean(periodMetadata?.periods?.length);
    const selectBarangay = (name) => {
        filters.setSelectedBarangay(name);
        if (name && !wideScreen) setDetailsOpen(true);
    };
    const displayFilters = { ...filters, setSelectedBarangay: selectBarangay };

    const {
        data: transportVolume = [],
        isLoading: transportLoading,
        isFetching: transportFetching,
        isError: transportError,
    } = useGetTransportVolume(filters.selectedYear, filters.selectedQuarter);

    // Primary survey query (Target Year) — use isLoading (isPending && isFetching) so disabled queries never stick in loading
    const {
        data: survey,
        isFetching: surveyFetching,
        isLoading: surveyLoading,
        isPlaceholderData: surveyPlaceholder,
        isError: surveyError,
    } = useGetHogSurvey(filters.selectedYear, filters.selectedQuarter);

    // Dedicated server-side full-year comparison query across all 3 map layers
    const {
        data: comparisonData,
        isFetching: comparisonFetching,
        isLoading: comparisonLoading,
        isPlaceholderData: comparisonPlaceholder,
        isError: comparisonError,
    } = useCompareYears(
        filters.isCompareMode ? filters.baselineYear : null,
        filters.isCompareMode ? filters.selectedYear : null,
    );

    const {
        comparisonStats,
        operationalTakeaway,
        secondaryTakeaway,
        topHotspots,
        topDensityHotspots,
        topOutflows,
        topShifts,
        unreportedBarangays,
        matchingBarangays,
        filteredTotals,
        reconciliation,
        totalPigs,
        municipalDensity,
        observedAreaKm2,
        isMapDataUpdating,
    } = useMapInsights({
        map,
        survey,
        comparisonData,
        transportVolume,
        surveyFetching,
        comparisonFetching,
        filters,
    });

    const selectedBarangayObj = filters.selectedBarangay
        ? (map || []).find(b => b.name.toLowerCase() === filters.selectedBarangay.toLowerCase())
        : null;
    const {
        data: barangayDirectory,
        isLoading: directoryLoading,
        isError: directoryError,
    } = useGetBarangayDirectory(selectedBarangayObj?.id, filters.selectedYear, filters.selectedQuarter);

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
            municipalDensity={municipalDensity}
            observedAreaKm2={observedAreaKm2}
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
            comparisonData={comparisonData || null}
            topHotspots={topHotspots}
            topDensityHotspots={topDensityHotspots}
            topOutflows={topOutflows}
            topShifts={topShifts}
            unreportedBarangays={unreportedBarangays}
            matchingBarangays={matchingBarangays}
            filteredTotals={filteredTotals}
            reconciliation={reconciliation}
            directory={barangayDirectory}
            directoryLoading={directoryLoading}
            directoryError={directoryError}
            transportVolume={transportVolume || []}
        />
    );

    const unavailableMessage = mapError ? 'Barangay boundaries could not be loaded. Refresh to try again.'
        : periodsError ? 'Survey periods could not be loaded. Refresh to try again.'
        : !periodsLoading && !hasSurveyPeriods ? 'No hog survey data uploaded yet. Use "Upload Survey" to add your first census.'
        : filters.isCompareMode && comparisonError
            ? 'Year comparison could not be loaded. Refresh to try again.'
            : filters.activeMapLayer === 'transport' && !filters.isCompareMode
                ? transportError ? 'Permit outflows could not be loaded. Refresh to try again.' : (!transportLoading && !transportFetching && !transportVolume.length) ? 'No transport figures available for this period.' : null
                : surveyError ? 'Census could not be loaded. Refresh to try again.' : null;

    const showUpdatingPill = isMapDataUpdating || periodsLoading || surveyLoading || (filters.activeMapLayer === 'transport' && transportFetching) || (filters.isCompareMode && comparisonLoading);

    return (
        <div className="flex h-[calc(100dvh-56px)] min-w-0 flex-1 flex-col gap-2.5 overflow-y-auto md:overflow-hidden bg-stone-100 p-2.5 md:p-3 lg:p-3.5 font-sans">
            {/* Page actions and unified filters */}
            <MapToolbar
                map={map}
                survey={survey || []}
                filters={displayFilters}
                filteredTotals={filteredTotals}
                onOpenUpload={() => setIsUploadModalOpen(true)}
            />

            {/* Map-first workspace */}
            <div className="grid min-h-0 min-w-0 flex-1 grid-cols-1 gap-3 md:grid-rows-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_360px]">
                <div className="relative flex min-h-[300px] md:min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-xs">
                    {(showUpdatingPill || (!wideScreen && !(filters.selectedBarangay && !detailsOpen))) && (
                        <div className="pointer-events-none absolute top-3 left-3 z-10 flex flex-wrap items-center gap-2">
                            {!wideScreen && !(filters.selectedBarangay && !detailsOpen) && (
                                <button
                                    type="button"
                                    onClick={() => setDetailsOpen(true)}
                                    className="pointer-events-auto inline-flex min-h-10 items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 text-xs font-semibold text-green-700 shadow-sm transition-colors hover:bg-green-50 focus-visible:outline-2 focus-visible:outline-green-700"
                                >
                                    <PanelRightOpen size={15} aria-hidden="true" /> View details
                                </button>
                            )}
                            {showUpdatingPill && !unavailableMessage && (
                                <div role="status" className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-2 shadow-sm">
                                    <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none text-green-700" />
                                    <span className="text-xs font-semibold text-stone-700">
                                        Updating…
                                    </span>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Interactive Map */}
                    <MainMap
                        ref={mapRef}
                        mapData={map}
                        surveyData={survey}
                        activeFilters={filters.activeFilters}
                        selectedBarangay={filters.selectedBarangay}
                        setSelectedBarangay={selectBarangay}
                        isCompareMode={filters.isCompareMode}
                        comparisonData={comparisonData || null}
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
                                        : filters.activeMapLayer === 'spatial_density'
                                            ? (selectedRecord?.has_observations && selectedRecord?.pigs_per_km2 != null
                                                ? `${Number(selectedRecord.pigs_per_km2).toLocaleString()} pigs/km²`
                                                : 'No observations')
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
                    <aside aria-label="Census details" className="min-h-0 min-w-0 overflow-y-auto rounded-xl border border-stone-200 bg-white shadow-xs">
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
