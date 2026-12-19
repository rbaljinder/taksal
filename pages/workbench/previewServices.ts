export interface Service {
  id: number;
  name: string;
  status: string;
  port?: number | null;
  preview_url?: string | null;
}

export function isWebService(service: Service) {
  if (/(^|[-_ .])(postgres(ql)?|mysql|redis|mongo(db)?|memcached|mariadb|db|cache)([-_ .]|$)/i.test(service.name)) return false;
  if (service.preview_url) return /^https?:\/\//i.test(service.preview_url);
  return !!service.port && ![3306, 5432, 6379, 11211, 27017].includes(service.port);
}

export function preferredPreview<T extends Service>(services: readonly T[], selected?: number | null) {
  const web = services.filter(isWebService);
  return web.find(p => p.id === selected) ?? web.find(p => p.status === 'healthy' || p.status === 'running') ?? web[0];
}
