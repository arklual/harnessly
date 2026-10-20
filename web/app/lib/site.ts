// Addresses of the services this installation works with, from the page's config (platform/config.ts): the tracker,
// the GitLab hosts, the documents and boards services and this page itself. Nothing here names a real host.
import { appConfig } from '@/platform/config';

const hostOf = (url: string | null): string | null => {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
};

/** A task's page in the tracker, or null when no tracker is configured. */
export const issueUrlOf = (key: string): string | null => {
  const template = appConfig().trackerIssueUrl;
  return template ? template.replaceAll('{key}', encodeURIComponent(key)) : null;
};

export const isTrackerHost = (host: string): boolean => {
  const { trackerHosts, trackerIssueUrl } = appConfig();
  return trackerHosts.includes(host) || hostOf(trackerIssueUrl) === host;
};

export const taskKeyRe = (): RegExp => new RegExp(`^(?:${appConfig().taskKeyPattern})$`);

export const gitlabHosts = (): string[] => appConfig().gitlabHosts;

/** The documents service (ly-solutions/artifacts) and the boards service (ly-solutions/boards). */
export const artifactsHost = (): string | null => hostOf(appConfig().artifactsUrl);
export const boardsHost = (): string | null => hostOf(appConfig().boardsUrl);
export const boardsOrigin = (): string | null => {
  const url = appConfig().boardsUrl;
  return url ? new URL(url).origin : null;
};

/** This page's host, as people know it ("open it on …"). */
export const appHost = (): string =>
  typeof window === 'undefined' ? appConfig().productName : window.location.host;
