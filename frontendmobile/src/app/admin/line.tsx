import React from 'react';
import {LineFormScreen} from '../../features/martin-index';
import {RequireRole} from '../../features/martin-common/RequireRole';
export default function Route(){return <RequireRole role="admin" title="Línea"><LineFormScreen/></RequireRole>;}
