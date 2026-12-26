import { liveJsonResponse } from '@arsvine/sdk/health';

export function GET() {
  return liveJsonResponse('realm');
}
