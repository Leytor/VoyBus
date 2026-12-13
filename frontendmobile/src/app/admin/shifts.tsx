import React from 'react';
import {AdminShiftsScreen} from '../../features/martin-index';
import {RequireRole} from '../../features/martin-common/RequireRole';
import NotificationBell from '../../features/martin-common/NotificationBell';
export default function Route(){return <RequireRole role="admin" title="Turnos y asignaciones" headerRight={()=><NotificationBell inbox="admin"/>}><AdminShiftsScreen/></RequireRole>;}
