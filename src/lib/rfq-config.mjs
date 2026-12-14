export const RFQ_REQUEST_LIMIT = 8 * 1024 * 1024;
export const RFQ_FILE_LIMIT = 8 * 1024 * 1024;
export const RFQ_FILE_EXTENSIONS = new Set(['pdf', 'step', 'stp', 'iges', 'igs', 'x_t', 'dwg', 'dxf', 'zip']);

const parseJson = value => {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return null; }
};

export function parseRfqSettings(records, language) {
  const record = records.find(item => item?.data?.language === language && (item.status ?? item.data.status) === 'published');
  if (!record) return {};
  const data = record.data ?? {};
  return {
    heading: data.heading,
    intro: data.intro,
    processOptions: parseJson(data.process_options),
    materialOptions: parseJson(data.material_options),
    quantityOptions: parseJson(data.quantity_options),
    documentOptions: parseJson(data.document_options),
    uploadHelp: data.upload_help,
    dynamicCopy: Object.fromEntries(Object.entries(parseJson(data.dynamic_copy) ?? {}).filter(([, value]) => typeof value === 'string')),
    formLayout: parseJson(data.form_layout),
  };
}

export function isAllowedRfqOption(value, options) {
  if (!value) return true;
  if (!Array.isArray(options)) return false;
  return options.some(option => option && typeof option.value === 'string' && option.value === value);
}

export function validateRfqOptions(data, settings) {
  const optionGroups = [
    ['process', settings.processOptions],
    ['material', settings.materialOptions],
    ['quantity', settings.quantityOptions],
  ];
  if (optionGroups.some(([field, options]) => !isAllowedRfqOption(data[field], options))) {
    return { ok: false, error: 'INVALID_OPTION' };
  }
  {
    const allowed = new Set((settings.documentOptions ?? []).map(option => option?.value).filter(value => typeof value === 'string'));
    if ((data.documents ?? []).some(value => !allowed.has(value))) {
      return { ok: false, error: 'INVALID_OPTION' };
    }
  }
  return { ok: true };
}

export function validateRfqAttachment(file) {
  if (!file || !file.name) return { ok: true };
  if (file.size > RFQ_FILE_LIMIT) return { ok: false, error: 'FILE_TOO_LARGE' };
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!RFQ_FILE_EXTENSIONS.has(extension)) return { ok: false, error: 'UNSUPPORTED_FILE' };
  return { ok: true };
}

export function safeRfqSubmission(form) {
  const allowed = ['name', 'email', 'company', 'country', 'phoneCountryCode', 'phone', 'process', 'material', 'quantity', 'tolerance', 'details', 'consent', 'documents', 'gclid', 'gbraid', 'wbraid', 'locale'];
  const data = {};
  for (const key of allowed) {
    const values = form.getAll(key).filter(value => typeof value === 'string').map(value => value.trim()).slice(0, 20);
    if (values.length) data[key] = key === 'documents' ? values : values[0].slice(0, 5000);
  }
  return data;
}

export function parseRfqLayout(value) {
  const layout = parseJson(value);
  if (!layout || typeof layout !== 'object' || Array.isArray(layout)) return {};
  const fields = names => Array.isArray(names)
    ? names.filter(name => typeof name === 'string' && /^[a-zA-Z][a-zA-Z0-9]*$/.test(name)).slice(0, 30)
    : undefined;
  return {
    main: fields(layout.main),
    optional: fields(layout.optional),
  };
}

export function applyRfqLayout(form, layout) {
  const main = form?.querySelector('.form-grid');
  const optional = form?.querySelector('.optional-fields');
  if (!main || !optional) return;
  const fields = new Map();
  for (const name of ['name', 'email', 'company', 'country', 'phone', 'phoneCountryCode', 'attachment', 'process', 'material', 'quantity', 'tolerance', 'documents', 'details']) {
    const input = form.querySelector(`[name="${name}"]`);
    const field = input?.closest('.phone-field, .country-field, .file-upload, fieldset') ?? input?.closest('label');
    if (field) fields.set(name, field);
  }
  const placed = new Set();
  const requiredNames = new Set(['name', 'email', 'company', 'country']);
  for (const [container, names] of [[main, layout.main], [optional, layout.optional]]) {
    const ordered = [];
    for (const name of names ?? []) {
      const field = fields.get(name);
      if (container === optional && requiredNames.has(name)) continue;
      if (!field || placed.has(field)) continue;
      placed.add(field);
      ordered.push(field);
    }
    // 未列出的字段仍然保留；同一复合控件只移动一次。
    if (ordered.length) container.prepend(...ordered);
  }
}
