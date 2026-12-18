import Redis from 'ioredis';

import * as env from '$app/env/private';

export const redis = new Redis(env.REDIS_URL ?? '', { lazyConnect: true });
