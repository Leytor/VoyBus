import React from 'react';
import {StopFormScreen} from '../../features/martin-index';
import {RequireRole} from '../../features/martin-common/RequireRole';
export default function Route(){return <RequireRole role="admin" title="Paradero"><StopFormScreen/></RequireRole>;}
