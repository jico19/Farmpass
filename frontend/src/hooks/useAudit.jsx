import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";

export const useGetAuditTrail = (limit = 10, offset = 0) => {
    return useQuery({
        queryKey: ['audit-trail', limit, offset],
        queryFn: async () => {
            const res = await api.get('/audit-trail/', {
                params: { limit, offset }
            })
            return res.data
        }
    })
}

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