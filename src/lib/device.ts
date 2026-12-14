import * as Device from 'expo-device';

/** The name a sign-in gives its token, shown in Settings, Devices. */
export const deviceName = () => Device.modelName ?? 'Nalar app';
