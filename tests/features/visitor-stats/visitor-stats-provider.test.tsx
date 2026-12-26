import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

import {
  useVisitorStats,
  VisitorStatsProvider,
} from '@/features/visitor-stats/model/VisitorStatsProvider';

function Consumer() {
  const stats = useVisitorStats();
  return (
    <output>
      {stats.status}:{stats.totalVisitors ?? '--'}:{stats.todayVisitors ?? '--'}
    </output>
  );
}

function TestTree({ children }: { children?: ReactNode }) {
  return <VisitorStatsProvider>{children ?? <Consumer />}</VisitorStatsProvider>;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('VisitorStatsProvider', () => {
  it('fetches once with GET and no-store and exposes validated telemetry counts', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          enabled: true,
          tracked: true,
          totalVisitors: 17,
          todayVisitors: 5,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(<TestTree />);

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('ready:17:5'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/visitor-stats',
      expect.objectContaining({ method: 'GET', cache: 'no-store' }),
    );
  });

  it('transitions to disabled when the API reports unprovisioned telemetry', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          enabled: false,
          tracked: false,
          totalVisitors: null,
          todayVisitors: null,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(<TestTree />);

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('disabled:--:--'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows an error state without retrying when the API fails', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

    render(<TestTree />);

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('error:--:--'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalled();
  });

  it('shows an error state when the API returns a 503 error response', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ error: 'visitor_stats_unavailable' }), { status: 503 }),
      );

    render(<TestTree />);

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('error:--:--'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalled();
  });
});
