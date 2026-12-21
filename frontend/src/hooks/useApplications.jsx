import { getErrorMessage } from '../lib/utils';
import { useQueryClient, useMutation, useQuery, keepPreviousData } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "../lib/api";


export const useApplication = (limit = 10, offset = 0, status, search, options = {}) => {
    const { activeOnly, ...queryOptions } = options;
    return useQuery({
        queryKey: ['application', limit, offset, status, search, Boolean(activeOnly)],
        queryFn: async () => {
            const params = { limit, offset, status, search };
            if (activeOnly) params.active_only = true;
            const res = await api.get('/application/', { params });
            return res.data;
        },
        placeholderData: keepPreviousData,
        staleTime: 1000 * 15, // 15 seconds fresh
        refetchOnWindowFocus: true,
        ...queryOptions,
    });
};

export const useApplicationSummary = (options = {}) => {
    return useQuery({
        queryKey: ['application-summary'],
        queryFn: async () => {
            const res = await api.get('/application/summary/');
            return res.data;
        },
        staleTime: 1000 * 15,
        refetchOnWindowFocus: true,
        ...options,
    });
};

export const useApplicationDetail = (id, options = {}) => {
    return useQuery({
        queryKey: ['application', id],
        queryFn: async () => {
            const res = await api.get(`/application/${id}/`)
            return res.data
        },
        enabled: !!id,
        staleTime: 1000 * 10,
        refetchOnWindowFocus: true,
        ...options,
    })
}

export const useDocument = (id) => {
    return useQuery({
        queryKey: ['doc', id],
        queryFn: async () => {
            const res = await api.get(`document/${id}/`)
            return res.data
        },
        enabled: !!id,
    })
}

export const useOCRUpdate = () => {
    const query = useQueryClient()
    return useMutation({
        mutationFn: async ({ id, data }) => {
            const res = await api.patch(`/ocr-validation/${id}/`, data)
            return res.data
        }, onSuccess: () => {
            toast.success('Details updated successfully.')
            query.invalidateQueries({ queryKey: ['application'] })
            query.invalidateQueries({ queryKey: ['doc'] })
        }, onError: (error) => {
            toast.error(getErrorMessage(error, "Could not complete this action."))
        }
    })
}


export const usePreValidateApplication = () => {
    return useMutation({
        mutationFn: async (formData) => {
            const res = await api.post('/application/pre-validate/', formData)
            return res.data
        },
        onError: (error) => {
            const data = error?.response?.data
            if (data?.code === 'document_mismatch') {
                toast.error("Document mismatch detected", {
                    description: "Please review the highlighted items before sending."
                })
                return
            }
            toast.error(getErrorMessage(error, "Could not validate your documents."))
        }
    })
}


export const useCreateApplication = () => {
    const query = useQueryClient()
    return useMutation({
        mutationFn: async (data) => {
            const res = await api.post('/application/', data)
            return res.data
        }, onSuccess: () => {
            toast.success('Successfully submitted your application.')
            query.invalidateQueries({ queryKey: ['application'] })
            query.invalidateQueries({ queryKey: ['application-summary'] })
            query.invalidateQueries({ queryKey: ['farmer_metrics'] })
            query.invalidateQueries({ queryKey: ['agri_metrics'] })
        }, onError: (error) => {
            if (error?.response?.data?.code === 'document_mismatch') {
                toast.error("Document mismatch detected", {
                    description: "Please review the highlighted items before sending."
                })
                return
            }
            toast.error(getErrorMessage(error, "Could not complete this action."))
        }
    })
}

export const useResubmitApplication = () => {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async ({ id, formData }) => {
            const res = await api.post(`/application/${id}/resubmit/`, formData)
            return res.data
        },
        onSuccess: () => {
            toast.success('Your application has been resubmitted.')
            queryClient.invalidateQueries({ queryKey: ['application'] })
            queryClient.invalidateQueries({ queryKey: ['application-summary'] })
            queryClient.invalidateQueries({ queryKey: ['farmer_metrics'] })
            queryClient.invalidateQueries({ queryKey: ['agri_metrics'] })
            queryClient.invalidateQueries({ queryKey: ['opv_metrics'] })
        },
        onError: (error) => {
            if (error?.response?.data?.code === 'document_mismatch') {
                toast.error("Document mismatch detected", {
                    description: "Please review the highlighted items before sending."
                })
                return
            }
            console.error(error.response)
            const detail = error.response?.data?.detail || "Could not resubmit application."
            toast.error(detail)
        }
    })
}

export const useEditApplication = () => {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: async ({ id, formData }) => {
            const res = await api.post(`/application/${id}/edit/`, formData)
            return res.data
        },
        onSuccess: (_, { id }) => {
            toast.success('Application updated and queued for OCR re-validation.')
            queryClient.invalidateQueries({ queryKey: ['application'] })
            queryClient.invalidateQueries({ queryKey: ['application', id] })
            queryClient.invalidateQueries({ queryKey: ['application-summary'] })
            queryClient.invalidateQueries({ queryKey: ['farmer_metrics'] })
            queryClient.invalidateQueries({ queryKey: ['agri_metrics'] })
        },
        onError: (error) => {
            if (error?.response?.data?.code === 'document_mismatch') {
                toast.error("Document mismatch detected", {
                    description: "Please review the highlighted items before saving."
                })
                return
            }
            toast.error(getErrorMessage(error, "Could not update application."))
        }
    })
}

export const useGetPermit = (id) => {
    return useQuery({
        queryKey: ['docs', id],
        queryFn: async () => {
            const res = await api.get(`/issued-permit/${id}/`)
            return res.data
        },
        refetchInterval: (query) => (query.state.data?.is_generating ? 3000 : false),
    })
}