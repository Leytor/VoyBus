import React from 'react';
import {DriverTripScreen} from '../../../features/martin-index';
import {RequireRole} from '../../../features/martin-common/RequireRole';
import NotificationBell from '../../../features/martin-common/NotificationBell';
export default function Route(){return <RequireRole role="driver" title="Viaje en curso" headerRight={()=><NotificationBell inbox="driver"/>}><DriverTripScreen/></RequireRole>;}
