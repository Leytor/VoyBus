import React from 'react';
import {FleetScreen} from '../../features/martin-index';
import {RequireRole} from '../../features/martin-common/RequireRole';
export default function Route(){return <RequireRole role="admin" title="Conductores y vehículos"><FleetScreen/></RequireRole>;}
