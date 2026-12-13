import React from 'react';
import {DriverFormScreen} from '../../features/martin-index';
import {RequireRole} from '../../features/martin-common/RequireRole';
export default function Route(){return <RequireRole role="admin" title="Conductor"><DriverFormScreen/></RequireRole>;}
