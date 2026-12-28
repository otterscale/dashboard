import { knownRules, USER_ACCESS } from '$lib/user-access';

import type { LayoutLoad } from './$types';

export const load: LayoutLoad = ({ data, depends }) => {
	depends(USER_ACCESS);

	return {
		loadedWorkspace: data,
		namespace: data.namespace,
		selfsubjectrulesreviewStatus: knownRules(data)
	};
};
