"""Pydantic request/response models shared across all routers."""
from pydantic import BaseModel, Field, EmailStr
from typing import List, Optional, Dict, Any


class UserRegister(BaseModel):
    full_name: str
    surname: str
    email: EmailStr
    physical_address: str
    country: str
    province: str
    password: str
    user_type: str  # 'user' or 'driver'
    terms_accepted: bool
    phone: Optional[str] = None


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class DriverVerification(BaseModel):
    vehicle_type: str
    bus_seats: Optional[str] = None
    bakkie_size: Optional[str] = None
    license_doc: Optional[str] = None
    roadworthy_doc: Optional[str] = None
    police_clearance_doc: Optional[str] = None
    id_doc: Optional[str] = None
    profile_photo: Optional[str] = None
    phone: Optional[str] = None
    license_plate: Optional[str] = None
    vehicle_photo: Optional[str] = None


class FleetRegistration(BaseModel):
    company_name: str
    cipc: str
    vehicles_count: int
    vehicle_types: List[str]


class JobCreate(BaseModel):
    item_type: str
    pickup_location: str
    pickup_lat: Optional[float] = None
    pickup_lng: Optional[float] = None
    dropoff_location: str
    dropoff_lat: Optional[float] = None
    dropoff_lng: Optional[float] = None
    pickup_date: str
    pickup_time: str
    vehicle_type: str
    bus_seats: Optional[str] = None
    bakkie_size: Optional[str] = None
    additional_info: Optional[str] = None
    is_fragile: bool = False
    photos: List[str] = []
    trip_type: Optional[str] = None
    number_of_people: Optional[str] = None
    trip_direction: Optional[str] = None
    travel_days: Optional[str] = None
    return_date: Optional[str] = None
    special_requests: Optional[str] = None
    # Staff Transport — per-person pickup addresses
    pickup_locations: Optional[List[str]] = None
    # Staff Transport — billing cycle
    payment_frequency: Optional[str] = None  # 'weekly' | 'monthly'


class JobUpdate(BaseModel):
    item_type: Optional[str] = None
    pickup_location: Optional[str] = None
    pickup_lat: Optional[float] = None
    pickup_lng: Optional[float] = None
    dropoff_location: Optional[str] = None
    dropoff_lat: Optional[float] = None
    dropoff_lng: Optional[float] = None
    pickup_date: Optional[str] = None
    pickup_time: Optional[str] = None
    vehicle_type: Optional[str] = None
    bus_seats: Optional[str] = None
    bakkie_size: Optional[str] = None
    additional_info: Optional[str] = None
    is_fragile: Optional[bool] = None
    photos: Optional[List[str]] = None
    trip_type: Optional[str] = None
    number_of_people: Optional[str] = None
    trip_direction: Optional[str] = None
    travel_days: Optional[str] = None
    return_date: Optional[str] = None
    special_requests: Optional[str] = None
    # Staff Transport — per-person pickup addresses
    pickup_locations: Optional[List[str]] = None
    # Staff Transport — billing cycle
    payment_frequency: Optional[str] = None  # 'weekly' | 'monthly'


class QuoteCreate(BaseModel):
    job_id: str
    amount: float
    message: Optional[str] = None
    labour: Optional[int] = None


class QuoteUpdate(BaseModel):
    amount: float
    message: Optional[str] = None
    labour: Optional[int] = None


class ChatMessage(BaseModel):
    job_id: str
    message: str


class WithdrawalRequest(BaseModel):
    amount: float


class RefundRequest(BaseModel):
    job_id: str
    reason: str


class WalletRefundRequest(BaseModel):
    bank_name: str
    account_holder: str
    account_number: str
    branch_code: Optional[str] = None


class BankDetails(BaseModel):
    bank_name: str
    account_number: str
    account_holder: str
    branch_code: Optional[str] = None


class AdminCreate(BaseModel):
    email: EmailStr
    password: str
    role: str  # support, finance, full_access


class SuggestionCreate(BaseModel):
    message: str
    suggestion_type: str  # suggestion or complaint


class DriverRating(BaseModel):
    rating: int  # 1-5
    comment: Optional[str] = None


class ForgotPasswordRequest(BaseModel):
    email: str


class ResetPasswordRequest(BaseModel):
    email: str
    code: str
    new_password: str


class EmailVerifyRequest(BaseModel):
    email: EmailStr
    code: str


class EmailResendRequest(BaseModel):
    email: EmailStr


class GoogleSessionRequest(BaseModel):
    session_id: str
    user_type: Optional[str] = None  # 'user' | 'driver' when started from sign-up


class GoogleCompleteRequest(BaseModel):
    signup_ticket: str
    user_type: str
    full_name: str
    surname: str
    physical_address: str
    country: str
    province: str
    phone: Optional[str] = None
    terms_accepted: bool


class AdminChangePasswordRequest(BaseModel):
    admin_id: Optional[str] = None
    change_token: Optional[str] = None
    current_password: str
    new_password: str


class ProfileUpdate(BaseModel):
    full_name: Optional[str] = None
    surname: Optional[str] = None
    physical_address: Optional[str] = None
    profile_photo: Optional[str] = None
    vehicle_photo: Optional[str] = None  # base64 image


class GeneralChatCreate(BaseModel):
    subject: Optional[str] = None
    initial_message: Optional[str] = None


class DeclineDriverBody(BaseModel):
    reason: Optional[str] = None
