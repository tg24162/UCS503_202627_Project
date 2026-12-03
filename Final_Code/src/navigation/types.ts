import type { NavigatorScreenParams } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { OcrResult } from '../ocr/types';
import type { User } from '../types/models';

export type TabParamList = {
  Home: undefined;
  Scan: undefined;
  Profile: undefined;
};

export type RootStackParamList = {
  Login: undefined;
  SignUp: undefined;
  ForgotPassword: undefined;
  RecoveryCode: { code: string; user?: User };
  Onboarding: undefined;
  Main: NavigatorScreenParams<TabParamList> | undefined;
  AddExpense: { id?: number } | undefined;
  TransactionHistory: { categoryId?: string; month?: string } | undefined;
  TransactionDetail: { id: number };
  RecurringList: undefined;
  RecurringForm: { id?: number } | undefined;
  Analytics: undefined;
  ReceiptReview: { ocr: OcrResult; imageUri: string; temporary: boolean };
  Budget: undefined;
  CategoryPreferences: undefined;
  CategoryThresholds: undefined;
  ChangeUsername: undefined;
  ChangePassword: undefined;
  ChangeEmail: undefined;
  DeleteAccount: undefined;
};

export type RootScreenProps<K extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, K>;

declare global {
  namespace ReactNavigation {
    // Declaration merging for typed navigation; intentionally empty.
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface RootParamList extends RootStackParamList {}
  }
}
