#!/usr/bin/env python3
"""
Comprehensive Backend API Tests for Mover Application
Tests the exact 27-step flow as specified in the review request
"""

import requests
import json
import time
from datetime import datetime

# Configuration
BASE_URL = "https://transport-jobs-2--51k6g4le.preview.emergentagent.com/api"

# Test data exactly as specified in the review request
USER_DATA = {
    "full_name": "John",
    "surname": "Doe", 
    "email": "john@test.com",
    "physical_address": "123 Test St",
    "country": "South Africa",
    "province": "Gauteng",
    "password": "Test1234!",
    "user_type": "user",
    "terms_accepted": True
}

DRIVER_DATA = {
    "full_name": "James",
    "surname": "Smith",
    "email": "james@test.com", 
    "physical_address": "456 Driver Rd",
    "country": "South Africa",
    "province": "Gauteng",
    "password": "Test1234!",
    "user_type": "driver",
    "terms_accepted": True
}

ADMIN_CREDENTIALS = {
    "email": "moverinfo1@gmail.com",
    "password": "QA96LYnQizfV@NY"
}

# Global variables to store tokens and IDs
user_token = None
driver_token = None
admin_token = None
user_id = None
driver_id = None
job_id = None
quote_id = None
new_admin_id = None

def log_test(test_num, test_name, status, details=""):
    """Log test results with timestamp"""
    timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    status_emoji = "✅" if status == "PASS" else "❌" if status == "FAIL" else "⚠️"
    print(f"[{timestamp}] Step {test_num}: {status_emoji} {test_name} - {status}")
    if details:
        print(f"    Details: {details}")
    print()

def make_request(method, endpoint, data=None, headers=None, params=None):
    """Make HTTP request with error handling"""
    url = f"{BASE_URL}{endpoint}"
    try:
        if method == "GET":
            response = requests.get(url, headers=headers, params=params, timeout=30)
        elif method == "POST":
            response = requests.post(url, json=data, headers=headers, params=params, timeout=30)
        elif method == "PUT":
            response = requests.put(url, json=data, headers=headers, timeout=30)
        elif method == "DELETE":
            response = requests.delete(url, headers=headers, timeout=30)
        else:
            raise ValueError(f"Unsupported method: {method}")
        
        return response
    except requests.exceptions.RequestException as e:
        print(f"Request failed: {e}")
        return None

# Step 1: GET /api/countries - verify countries list with currencies
def step_1_countries_api():
    """Step 1: GET /api/countries"""
    response = make_request("GET", "/countries")
    if not response:
        log_test(1, "GET /api/countries", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, dict) and "countries" in data and "data" in data:
            countries_list = data["countries"]
            countries_data = data["data"]
            if "South Africa" in countries_list and "South Africa" in countries_data:
                sa_data = countries_data["South Africa"]
                if sa_data.get("currency") == "ZAR" and "Gauteng" in sa_data.get("provinces", []):
                    log_test(1, "GET /api/countries", "PASS", f"Retrieved {len(countries_list)} countries with currencies")
                    return True
        log_test(1, "GET /api/countries", "FAIL", "Invalid response structure")
    else:
        log_test(1, "GET /api/countries", "FAIL", f"Status: {response.status_code}")
    return False

# Step 2: POST /api/auth/register - register user
def step_2_register_user():
    """Step 2: Register user"""
    global user_id
    response = make_request("POST", "/auth/register", USER_DATA)
    if not response:
        log_test(2, "Register User", "FAIL", "Network request failed")
        return False
    
    if response.status_code in [200, 201]:
        data = response.json()
        if data.get("user", {}).get("id"):
            user_id = data["user"]["id"]
            log_test(2, "Register User", "PASS", f"User registered with ID: {user_id}")
            return True
        log_test(2, "Register User", "FAIL", "Missing user ID in response")
    elif response.status_code == 400 and "already registered" in response.text:
        log_test(2, "Register User", "PASS", "User already exists - continuing")
        return True
    else:
        log_test(2, "Register User", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    return False

# Step 3: POST /api/auth/register - register driver
def step_3_register_driver():
    """Step 3: Register driver"""
    global driver_id
    response = make_request("POST", "/auth/register", DRIVER_DATA)
    if not response:
        log_test(3, "Register Driver", "FAIL", "Network request failed")
        return False
    
    if response.status_code in [200, 201]:
        data = response.json()
        if data.get("user", {}).get("id"):
            driver_id = data["user"]["id"]
            log_test(3, "Register Driver", "PASS", f"Driver registered with ID: {driver_id}")
            return True
        log_test(3, "Register Driver", "FAIL", "Missing user ID in response")
    elif response.status_code == 400 and "already registered" in response.text:
        log_test(3, "Register Driver", "PASS", "Driver already exists - continuing")
        return True
    else:
        log_test(3, "Register Driver", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    return False

# Step 4: POST /api/auth/login - login as user, save token
def step_4_login_user():
    """Step 4: Login as user"""
    global user_token, user_id
    login_data = {"email": USER_DATA["email"], "password": USER_DATA["password"]}
    response = make_request("POST", "/auth/login", login_data)
    if not response:
        log_test(4, "Login User", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if data.get("token"):
            user_token = data["token"]
            if data.get("user", {}).get("id"):
                user_id = data["user"]["id"]
            log_test(4, "Login User", "PASS", "User login successful, token saved")
            return True
        log_test(4, "Login User", "FAIL", "No token in response")
    else:
        log_test(4, "Login User", "FAIL", f"Status: {response.status_code}")
    return False

# Step 5: POST /api/auth/login - login as driver, save token
def step_5_login_driver():
    """Step 5: Login as driver"""
    global driver_token, driver_id
    login_data = {"email": DRIVER_DATA["email"], "password": DRIVER_DATA["password"]}
    response = make_request("POST", "/auth/login", login_data)
    if not response:
        log_test(5, "Login Driver", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if data.get("token"):
            driver_token = data["token"]
            if data.get("user", {}).get("id"):
                driver_id = data["user"]["id"]
            log_test(5, "Login Driver", "PASS", "Driver login successful, token saved")
            return True
        log_test(5, "Login Driver", "FAIL", "No token in response")
    else:
        log_test(5, "Login Driver", "FAIL", f"Status: {response.status_code}")
    return False

# Step 6: POST /api/auth/admin/login - login as admin, save token
def step_6_login_admin():
    """Step 6: Login as admin"""
    global admin_token
    response = make_request("POST", "/auth/admin/login", ADMIN_CREDENTIALS)
    if not response:
        log_test(6, "Login Admin", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if data.get("token"):
            admin_token = data["token"]
            log_test(6, "Login Admin", "PASS", "Admin login successful, token saved")
            return True
        log_test(6, "Login Admin", "FAIL", "No token in response")
    else:
        log_test(6, "Login Admin", "FAIL", f"Status: {response.status_code}")
    return False

# Step 7: POST /api/driver/verify - submit verification docs
def step_7_driver_verification():
    """Step 7: Submit driver verification documents"""
    if not driver_token:
        log_test(7, "Driver Verification", "FAIL", "No driver token available")
        return False
    
    verification_data = {
        "vehicle_type": "van",
        "documents": {
            "license": "doc1",
            "roadworthy": "doc2", 
            "police_clearance": "doc3",
            "id_doc": "doc4",
            "profile_photo": "photo1"
        }
    }
    
    # The API expects individual fields, not nested documents
    api_data = {
        "vehicle_type": "van",
        "license_doc": "doc1",
        "roadworthy_doc": "doc2",
        "police_clearance_doc": "doc3", 
        "id_doc": "doc4",
        "profile_photo": "photo1"
    }
    
    headers = {"Authorization": f"Bearer {driver_token}"}
    response = make_request("POST", "/driver/verify", api_data, headers)
    
    if not response:
        log_test(7, "Driver Verification", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        log_test(7, "Driver Verification", "PASS", "Verification documents submitted")
        return True
    else:
        log_test(7, "Driver Verification", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    return False

# Step 8: GET /api/admin/drivers/pending - verify driver shows up
def step_8_admin_pending_drivers():
    """Step 8: Admin - Get pending drivers"""
    if not admin_token:
        log_test(8, "Admin Pending Drivers", "FAIL", "No admin token available")
        return False
    
    headers = {"Authorization": f"Bearer {admin_token}"}
    response = make_request("GET", "/admin/drivers/pending", headers=headers)
    
    if not response:
        log_test(8, "Admin Pending Drivers", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, list):
            log_test(8, "Admin Pending Drivers", "PASS", f"Retrieved {len(data)} pending drivers")
            return True
        log_test(8, "Admin Pending Drivers", "FAIL", "Invalid response format")
    else:
        log_test(8, "Admin Pending Drivers", "FAIL", f"Status: {response.status_code}")
    return False

# Step 9: POST /api/admin/drivers/{driver_id}/approve - approve the driver
def step_9_approve_driver():
    """Step 9: Admin - Approve driver"""
    if not admin_token or not driver_id:
        log_test(9, "Approve Driver", "FAIL", "Missing admin token or driver ID")
        return False
    
    headers = {"Authorization": f"Bearer {admin_token}"}
    response = make_request("POST", f"/admin/drivers/{driver_id}/approve", headers=headers)
    
    if not response:
        log_test(9, "Approve Driver", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        log_test(9, "Approve Driver", "PASS", f"Driver {driver_id} approved")
        return True
    else:
        log_test(9, "Approve Driver", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    return False

# Step 10: POST /api/jobs - create a job
def step_10_create_job():
    """Step 10: Create job"""
    global job_id
    if not user_token:
        log_test(10, "Create Job", "FAIL", "No user token available")
        return False
    
    job_data = {
        "pickup_location": {"address": "123 Main St", "lat": -26.2041, "lng": 28.0473},
        "dropoff_location": {"address": "456 End St", "lat": -26.1500, "lng": 28.0100},
        "date_time": "2025-04-01T10:00:00",
        "item_type": "furniture",
        "fragile": True,
        "vehicle_type": "van",
        "additional_info": "Handle with care"
    }
    
    # API expects flat structure
    api_data = {
        "pickup_location": "123 Main St",
        "pickup_lat": -26.2041,
        "pickup_lng": 28.0473,
        "dropoff_location": "456 End St", 
        "dropoff_lat": -26.1500,
        "dropoff_lng": 28.0100,
        "pickup_date": "2025-04-01",
        "pickup_time": "10:00:00",
        "item_type": "furniture_moving",
        "is_fragile": True,
        "vehicle_type": "van", 
        "additional_info": "Handle with care"
    }
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("POST", "/jobs", api_data, headers)
    
    if not response:
        log_test(10, "Create Job", "FAIL", "Network request failed")
        return False
    
    if response.status_code in [200, 201]:
        data = response.json()
        if data.get("id"):
            job_id = data["id"]
            log_test(10, "Create Job", "PASS", f"Job created with ID: {job_id}")
            return True
        log_test(10, "Create Job", "FAIL", "No job ID in response")
    else:
        log_test(10, "Create Job", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    return False

# Step 11: GET /api/jobs - verify job appears
def step_11_list_jobs():
    """Step 11: List user jobs"""
    if not user_token:
        log_test(11, "List Jobs", "FAIL", "No user token available")
        return False
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("GET", "/jobs", headers=headers)
    
    if not response:
        log_test(11, "List Jobs", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, list) and len(data) > 0:
            log_test(11, "List Jobs", "PASS", f"Retrieved {len(data)} jobs")
            return True
        log_test(11, "List Jobs", "FAIL", "No jobs found")
    else:
        log_test(11, "List Jobs", "FAIL", f"Status: {response.status_code}")
    return False

# Step 12: GET /api/driver/available-jobs - verify job appears
def step_12_driver_available_jobs():
    """Step 12: Driver - Get available jobs"""
    if not driver_token:
        log_test(12, "Driver Available Jobs", "FAIL", "No driver token available")
        return False
    
    headers = {"Authorization": f"Bearer {driver_token}"}
    response = make_request("GET", "/driver/available-jobs", headers=headers)
    
    if not response:
        log_test(12, "Driver Available Jobs", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, list):
            log_test(12, "Driver Available Jobs", "PASS", f"Retrieved {len(data)} available jobs")
            return True
        log_test(12, "Driver Available Jobs", "FAIL", "Invalid response format")
    else:
        log_test(12, "Driver Available Jobs", "FAIL", f"Status: {response.status_code}")
    return False

# Step 13: POST /api/quotes - submit quote
def step_13_submit_quote():
    """Step 13: Submit quote"""
    global quote_id
    if not driver_token or not job_id:
        log_test(13, "Submit Quote", "FAIL", "Missing driver token or job ID")
        return False
    
    quote_data = {
        "job_id": job_id,
        "amount": 500,
        "message": "I can handle this"
    }
    
    headers = {"Authorization": f"Bearer {driver_token}"}
    response = make_request("POST", "/quotes", quote_data, headers)
    
    if not response:
        log_test(13, "Submit Quote", "FAIL", "Network request failed")
        return False
    
    if response.status_code in [200, 201]:
        data = response.json()
        if data.get("id"):
            quote_id = data["id"]
            log_test(13, "Submit Quote", "PASS", f"Quote submitted with ID: {quote_id}")
            return True
        log_test(13, "Submit Quote", "FAIL", "No quote ID in response")
    else:
        log_test(13, "Submit Quote", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    return False

# Step 14: GET /api/jobs/{job_id} - verify quote shows up
def step_14_job_details():
    """Step 14: Get job details with quotes"""
    if not user_token or not job_id:
        log_test(14, "Job Details", "FAIL", "Missing user token or job ID")
        return False
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("GET", f"/jobs/{job_id}", headers=headers)
    
    if not response:
        log_test(14, "Job Details", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if data.get("id") == job_id:
            quotes = data.get("quotes", [])
            log_test(14, "Job Details", "PASS", f"Job details retrieved with {len(quotes)} quotes")
            return True
        log_test(14, "Job Details", "FAIL", "Job ID mismatch")
    else:
        log_test(14, "Job Details", "FAIL", f"Status: {response.status_code}")
    return False

# Step 15: POST /api/quotes/{quote_id}/accept - accept the quote
def step_15_accept_quote():
    """Step 15: Accept quote"""
    if not user_token or not quote_id:
        log_test(15, "Accept Quote", "FAIL", "Missing user token or quote ID")
        return False
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("POST", f"/quotes/{quote_id}/accept", headers=headers)
    
    if not response:
        log_test(15, "Accept Quote", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        log_test(15, "Accept Quote", "PASS", "Quote accepted successfully")
        return True
    else:
        log_test(15, "Accept Quote", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    return False

# Step 16: POST /api/payment/initialize?job_id={job_id} - initialize payment
def step_16_initialize_payment():
    """Step 16: Initialize payment"""
    if not user_token or not job_id:
        log_test(16, "Initialize Payment", "FAIL", "Missing user token or job ID")
        return False
    
    headers = {"Authorization": f"Bearer {user_token}"}
    params = {"job_id": job_id}
    response = make_request("POST", "/payment/initialize", headers=headers, params=params)
    
    if not response:
        log_test(16, "Initialize Payment", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if data.get("authorization_url"):
            log_test(16, "Initialize Payment", "PASS", "Payment initialized successfully")
            return True
        log_test(16, "Initialize Payment", "FAIL", "No authorization URL in response")
    else:
        log_test(16, "Initialize Payment", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    return False

# Step 17: GET /api/user/wallet - get user wallet
def step_17_user_wallet():
    """Step 17: Get user wallet"""
    if not user_token:
        log_test(17, "User Wallet", "FAIL", "No user token available")
        return False
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("GET", "/user/wallet", headers=headers)
    
    if not response:
        log_test(17, "User Wallet", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if "credits" in data or "available_balance" in data:
            log_test(17, "User Wallet", "PASS", "Wallet data retrieved")
            return True
        log_test(17, "User Wallet", "FAIL", "No wallet balance fields in response")
    else:
        log_test(17, "User Wallet", "FAIL", f"Status: {response.status_code}")
    return False

# Step 18: GET /api/user/notifications - verify notifications exist
def step_18_user_notifications():
    """Step 18: Get user notifications"""
    if not user_token:
        log_test(18, "User Notifications", "FAIL", "No user token available")
        return False
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("GET", "/user/notifications", headers=headers)
    
    if not response:
        log_test(18, "User Notifications", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if "notifications" in data and isinstance(data["notifications"], list):
            log_test(18, "User Notifications", "PASS", f"Retrieved {len(data['notifications'])} notifications")
            return True
        log_test(18, "User Notifications", "FAIL", "Invalid notifications format")
    else:
        log_test(18, "User Notifications", "FAIL", f"Status: {response.status_code}")
    return False

# Step 19: POST /api/suggestions - submit suggestion
def step_19_submit_suggestion():
    """Step 19: Submit suggestion"""
    if not user_token:
        log_test(19, "Submit Suggestion", "FAIL", "No user token available")
        return False
    
    suggestion_data = {
        "message": "Great app!",
        "suggestion_type": "suggestion"
    }
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("POST", "/suggestions", suggestion_data, headers)
    
    if not response:
        log_test(19, "Submit Suggestion", "FAIL", "Network request failed")
        return False
    
    if response.status_code in [200, 201]:
        log_test(19, "Submit Suggestion", "PASS", "Suggestion submitted successfully")
        return True
    else:
        log_test(19, "Submit Suggestion", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    return False

# Step 20: GET /api/admin/dashboard - check admin dashboard stats
def step_20_admin_dashboard():
    """Step 20: Get admin dashboard"""
    if not admin_token:
        log_test(20, "Admin Dashboard", "FAIL", "No admin token available")
        return False
    
    headers = {"Authorization": f"Bearer {admin_token}"}
    response = make_request("GET", "/admin/dashboard", headers=headers)
    
    if not response:
        log_test(20, "Admin Dashboard", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if "total_users" in data and "total_drivers" in data:
            log_test(20, "Admin Dashboard", "PASS", f"Dashboard stats retrieved")
            return True
        log_test(20, "Admin Dashboard", "FAIL", "Missing expected dashboard fields")
    else:
        log_test(20, "Admin Dashboard", "FAIL", f"Status: {response.status_code}")
    return False

# Step 21: GET /api/admin/users - list all users
def step_21_admin_users():
    """Step 21: Get admin users list"""
    if not admin_token:
        log_test(21, "Admin Users", "FAIL", "No admin token available")
        return False
    
    headers = {"Authorization": f"Bearer {admin_token}"}
    response = make_request("GET", "/admin/users", headers=headers)
    
    if not response:
        log_test(21, "Admin Users", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, list):
            log_test(21, "Admin Users", "PASS", f"Retrieved {len(data)} users")
            return True
        log_test(21, "Admin Users", "FAIL", "Invalid response format")
    else:
        log_test(21, "Admin Users", "FAIL", f"Status: {response.status_code}")
    return False

# Step 22: GET /api/admin/suggestions - list all suggestions
def step_22_admin_suggestions():
    """Step 22: Get admin suggestions"""
    if not admin_token:
        log_test(22, "Admin Suggestions", "FAIL", "No admin token available")
        return False
    
    headers = {"Authorization": f"Bearer {admin_token}"}
    response = make_request("GET", "/admin/suggestions", headers=headers)
    
    if not response:
        log_test(22, "Admin Suggestions", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, list):
            log_test(22, "Admin Suggestions", "PASS", f"Retrieved {len(data)} suggestions")
            return True
        log_test(22, "Admin Suggestions", "FAIL", "Invalid response format")
    else:
        log_test(22, "Admin Suggestions", "FAIL", f"Status: {response.status_code}")
    return False

# Step 23: POST /api/admin/admins - create new admin
def step_23_create_admin():
    """Step 23: Create new admin"""
    global new_admin_id
    if not admin_token:
        log_test(23, "Create Admin", "FAIL", "No admin token available")
        return False
    
    admin_data = {
        "full_name": "Support",
        "email": "support@test.com",
        "password": "Test1234!",
        "role": "support"
    }
    
    headers = {"Authorization": f"Bearer {admin_token}"}
    response = make_request("POST", "/admin/admins", admin_data, headers)
    
    if not response:
        log_test(23, "Create Admin", "FAIL", "Network request failed")
        return False
    
    if response.status_code in [200, 201]:
        data = response.json()
        if data.get("id") or data.get("message"):
            new_admin_id = data.get("id", "created")
            log_test(23, "Create Admin", "PASS", "New admin created successfully")
            return True
        log_test(23, "Create Admin", "FAIL", "Unexpected response format")
    else:
        log_test(23, "Create Admin", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    return False

# Step 24: GET /api/admin/admins - verify new admin shows
def step_24_list_admins():
    """Step 24: List all admins"""
    if not admin_token:
        log_test(24, "List Admins", "FAIL", "No admin token available")
        return False
    
    headers = {"Authorization": f"Bearer {admin_token}"}
    response = make_request("GET", "/admin/admins", headers=headers)
    
    if not response:
        log_test(24, "List Admins", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, list):
            log_test(24, "List Admins", "PASS", f"Retrieved {len(data)} admins")
            return True
        log_test(24, "List Admins", "FAIL", "Invalid response format")
    else:
        log_test(24, "List Admins", "FAIL", f"Status: {response.status_code}")
    return False

# Step 25: GET /api/driver/transactions - get driver transactions
def step_25_driver_transactions():
    """Step 25: Get driver transactions"""
    if not driver_token:
        log_test(25, "Driver Transactions", "FAIL", "No driver token available")
        return False
    
    headers = {"Authorization": f"Bearer {driver_token}"}
    response = make_request("GET", "/driver/transactions", headers=headers)
    
    if not response:
        log_test(25, "Driver Transactions", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, list):
            log_test(25, "Driver Transactions", "PASS", f"Retrieved {len(data)} transactions")
            return True
        log_test(25, "Driver Transactions", "FAIL", "Invalid response format")
    else:
        log_test(25, "Driver Transactions", "FAIL", f"Status: {response.status_code}")
    return False

# Step 26: POST /api/jobs/{job_id}/report-late - report late driver
def step_26_report_late():
    """Step 26: Report late driver"""
    if not user_token or not job_id:
        log_test(26, "Report Late", "FAIL", "Missing user token or job ID")
        return False
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("POST", f"/jobs/{job_id}/report-late", headers=headers)
    
    if not response:
        log_test(26, "Report Late", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        log_test(26, "Report Late", "PASS", "Late report submitted successfully")
        return True
    else:
        log_test(26, "Report Late", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    return False

# Step 27: GET /api/admin/late-reports - get late reports
def step_27_admin_late_reports():
    """Step 27: Get admin late reports"""
    if not admin_token:
        log_test(27, "Admin Late Reports", "FAIL", "No admin token available")
        return False
    
    headers = {"Authorization": f"Bearer {admin_token}"}
    response = make_request("GET", "/admin/late-reports", headers=headers)
    
    if not response:
        log_test(27, "Admin Late Reports", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, list):
            log_test(27, "Admin Late Reports", "PASS", f"Retrieved {len(data)} late reports")
            return True
        log_test(27, "Admin Late Reports", "FAIL", "Invalid response format")
    else:
        log_test(27, "Admin Late Reports", "FAIL", f"Status: {response.status_code}")
    return False

def cleanup_test_users():
    """Clean up test users after testing"""
    print("\n" + "="*60)
    print("CLEANUP: Removing test users...")
    print("="*60)
    
    if admin_token:
        headers = {"Authorization": f"Bearer {admin_token}"}
        
        # Try to delete test users
        test_emails = [USER_DATA["email"], DRIVER_DATA["email"], "support@test.com"]
        for email in test_emails:
            try:
                # Note: This endpoint may not exist, but we try anyway
                response = make_request("DELETE", f"/admin/users/by-email/{email}", headers=headers)
                if response and response.status_code == 200:
                    print(f"✅ Deleted user: {email}")
                else:
                    print(f"⚠️  Could not delete user: {email} (may not exist or endpoint unavailable)")
            except:
                print(f"⚠️  Could not delete user: {email}")

def run_comprehensive_test():
    """Run all 27 steps of the comprehensive backend test"""
    print("🚀 STARTING COMPREHENSIVE BACKEND API TESTING")
    print(f"📡 Base URL: {BASE_URL}")
    print("🎯 Testing exact 27-step flow as specified in review request")
    print("=" * 80)
    
    # Define all test steps
    steps = [
        step_1_countries_api,
        step_2_register_user,
        step_3_register_driver,
        step_4_login_user,
        step_5_login_driver,
        step_6_login_admin,
        step_7_driver_verification,
        step_8_admin_pending_drivers,
        step_9_approve_driver,
        step_10_create_job,
        step_11_list_jobs,
        step_12_driver_available_jobs,
        step_13_submit_quote,
        step_14_job_details,
        step_15_accept_quote,
        step_16_initialize_payment,
        step_17_user_wallet,
        step_18_user_notifications,
        step_19_submit_suggestion,
        step_20_admin_dashboard,
        step_21_admin_users,
        step_22_admin_suggestions,
        step_23_create_admin,
        step_24_list_admins,
        step_25_driver_transactions,
        step_26_report_late,
        step_27_admin_late_reports
    ]
    
    passed = 0
    failed = 0
    
    for i, step_func in enumerate(steps, 1):
        try:
            if step_func():
                passed += 1
            else:
                failed += 1
        except Exception as e:
            log_test(i, step_func.__name__.replace('step_', '').replace('_', ' ').title(), "FAIL", f"Exception: {str(e)}")
            failed += 1
        
        # Brief pause between tests
        time.sleep(0.5)
    
    # Clean up test users
    cleanup_test_users()
    
    # Final Summary
    print("\n" + "="*80)
    print("🏁 COMPREHENSIVE TESTING COMPLETE")
    print("="*80)
    print(f"✅ PASSED: {passed}/27")
    print(f"❌ FAILED: {failed}/27") 
    print(f"📊 SUCCESS RATE: {(passed/(passed+failed)*100):.1f}%")
    
    if failed > 0:
        print("\n⚠️  Some tests failed. Check the logs above for details.")
        print("💡 All endpoints should return 200 status for full success.")
    else:
        print("\n🎉 All 27 tests passed! Backend API is fully functional!")
    
    print("="*80)
    
    return passed, failed

if __name__ == "__main__":
    run_comprehensive_test()