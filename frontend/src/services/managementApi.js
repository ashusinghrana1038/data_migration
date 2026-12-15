import axiosInstance from './axiosInstance';

export const getUserPermissions = async (email) => {
  const response = await axiosInstance.get('/user-mgmt/groups-permissions-by-email', {
    params: { email },
  });
  return response.data;
};
