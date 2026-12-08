import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";

export const useGetAuditTrail = (
    limit = 15,
    offset = 0,
    { search = "", category = "all", dateRange = "all" } = {}
) => {
    return useQuery({
        queryKey: ["audit-trail", limit, offset, search, category, dateRange],
        queryFn: async () => {
            const params = { limit, offset };
            if (search) params.search = search;
            if (category && category !== "all") params.category = category;
            if (dateRange && dateRange !== "all") params.date_range = dateRange;

            const res = await api.get("/audit-trail/", { params });
            return res.data;
        },
        placeholderData: keepPreviousData,
    });
};

export const useGetAuditTrailStats = () => {
    return useQuery({
        queryKey: ['audit-trail-stats'],
        queryFn: async () => {
            const res = await api.get('/audit-trail/stats/')
            return res.data
        },
        staleTime: 30000,
    })
}