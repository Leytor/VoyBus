import React from 'react';
import {DriverShiftsScreen} from '../../features/martin-index';
import {RequireRole} from '../../features/martin-common/RequireRole';
import NotificationBell from '../../features/martin-common/NotificationBell';
export default function Route(){return <RequireRole role="driver" title="Mis turnos" headerRight={()=><NotificationBell inbox="driver"/>}><DriverShiftsScreen/></RequireRole>;}
