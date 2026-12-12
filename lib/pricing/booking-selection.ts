import type { SupabaseClient } from '@supabase/supabase-js';

type SelectionInput = {
  salonId: string;
  serviceIds: string[];
  optionIds?: string[];
  bundle?: boolean;
};

type Extra = { id: string; name: string; price: number; option_id?: string };

type ServiceRow = {
  id: string; salon_id: string; is_active: boolean | null; name_de: string; name_en: string;
  price: number; duration_minutes: number; buffer_minutes: number | null;
};
type OptionRow = {
  id: string; service_id: string; name_de: string; name_en: string;
  price: number; duration_minutes: number;
};

const isIds = (ids: unknown): ids is string[] =>
  Array.isArray(ids) && ids.every((id) => typeof id === 'string' && id.length > 0) && new Set(ids).size === ids.length;

function price(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 && Number.isSafeInteger(Math.round(amount * 100)) ? amount : null;
}

/** Resolve customer selections against live rows; the caller owns salon visibility and bundle pricing. */
export async function loadBookingSelection(
  admin: SupabaseClient,
  input: SelectionInput,
): Promise<{ totalMinutes: number; primaryPrice: number; extras: Extra[] } | null> {
  const { salonId, serviceIds, optionIds = [], bundle = false } = input;
  if (typeof salonId !== 'string' || !salonId || !isIds(serviceIds) || serviceIds.length < 1 || serviceIds.length > 11 || !isIds(optionIds) || optionIds.length > serviceIds.length || (bundle && optionIds.length > 0)) return null;

  const { data: serviceData, error: serviceError } = await admin.from('services')
    .select('id, salon_id, is_active, name_de, name_en, price, duration_minutes, buffer_minutes')
    .in('id', serviceIds).eq('salon_id', salonId);
  if (serviceError) throw serviceError;
  if (!Array.isArray(serviceData)) throw new Error('Invalid services response');
  const services = serviceData as ServiceRow[];
  if (services.length !== serviceIds.length || services.some((s) => s.salon_id !== salonId || s.is_active !== true)) return null;
  const serviceById = new Map(services.map((s) => [s.id, s]));
  if (serviceById.size !== serviceIds.length || serviceIds.some((id) => !serviceById.has(id))) return null;

  let options: OptionRow[] = [];
  if (!bundle) {
    const { data, error } = await admin.from('service_options')
      .select('id, service_id, name_de, name_en, price, duration_minutes')
      .in('service_id', serviceIds);
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error('Invalid service options response');
    options = data as OptionRow[];
  }
  const optionById = new Map(options.map((o) => [o.id, o]));
  const selectedByService = new Map<string, OptionRow>();
  for (const id of optionIds) {
    const option = optionById.get(id);
    if (!option || !serviceById.has(option.service_id) || selectedByService.has(option.service_id)) return null;
    selectedByService.set(option.service_id, option);
  }
  if (!bundle && options.some((o) => !selectedByService.has(o.service_id))) return null;

  let totalMinutes = 0;
  let primaryPrice = 0;
  const extras: Extra[] = [];
  for (const [index, id] of serviceIds.entries()) {
    const service = serviceById.get(id)!;
    const option = selectedByService.get(id);
    const basePrice = price(service.price);
    const selectedPrice = option ? price(option.price) : basePrice;
    const duration = option ? option.duration_minutes : service.duration_minutes;
    const buffer = service.buffer_minutes ?? 0;
    if (basePrice === null || selectedPrice === null || !Number.isSafeInteger(duration) || duration <= 0 || !Number.isSafeInteger(buffer) || buffer < 0) return null;
    totalMinutes += duration + buffer;
    if (!Number.isSafeInteger(totalMinutes)) return null;
    if (index === 0) {
      primaryPrice = basePrice;
      if (option) extras.push({ id, name: option.name_de || option.name_en, price: Math.round((selectedPrice - basePrice) * 100) / 100, option_id: option.id });
    } else {
      extras.push({ id, name: service.name_de || service.name_en, price: selectedPrice, ...(option ? { option_id: option.id } : {}) });
    }
  }
  return { totalMinutes, primaryPrice, extras };
}
