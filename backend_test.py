#!/usr/bin/env python3
"""
Comprehensive Backend API Tests for Mover Application
Tests all API endpoints in the correct sequence with authentication flow
"""

import requests
import json
import time
from datetime import datetime

# Configuration
BASE_URL = "https://relocation-hub-48.preview.emergentagent.com/api"
TEST_USER_DATA = {
    "email": "testuser@test.com", 
    "password": "Test1234!",
    "full_name": "John",
    "surname": "Doe",
    "country": "South Africa",
    "province": "Gauteng",
    "physical_address": "123 Test Street",
    "user_type": "user",
    "terms_accepted": True
}

TEST_DRIVER_DATA = {
    "email": "testdriver@test.com",
    "password": "Test1234!", 
    "full_name": "James",
    "surname": "Smith",
    "country": "South Africa",
    "province": "Gauteng",
    "physical_address": "456 Driver Road",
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

def log_test(test_name, status, details=""):
    """Log test results with timestamp"""
    timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    status_emoji = "✅" if status == "PASS" else "❌" if status == "FAIL" else "⚠️"
    print(f"[{timestamp}] {status_emoji} {test_name}: {status}")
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

def test_countries_api():
    """Test 1: Countries API (no auth required)"""
    print("=" * 60)
    print("TEST 1: COUNTRIES API")
    print("=" * 60)
    
    response = make_request("GET", "/countries")
    if not response:
        log_test("Countries API", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, dict) and "countries" in data and "data" in data:
            countries_list = data["countries"]
            countries_data = data["data"]
            if "South Africa" in countries_list and "South Africa" in countries_data:
                sa_data = countries_data["South Africa"]
                if sa_data.get("currency") == "ZAR" and "Gauteng" in sa_data.get("provinces", []):
                    log_test("Countries API", "PASS", f"Retrieved {len(countries_list)} countries successfully")
                    return True
                else:
                    log_test("Countries API", "FAIL", "South Africa data format incorrect")
            else:
                log_test("Countries API", "FAIL", f"Missing South Africa data. Got: {list(countries_data.keys())[:5]}")
        else:
            log_test("Countries API", "FAIL", f"Invalid response format. Got keys: {list(data.keys()) if isinstance(data, dict) else type(data)}")
    else:
        log_test("Countries API", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_user_registration():
    """Test 2: User Registration"""
    global user_id
    print("=" * 60)
    print("TEST 2: USER REGISTRATION")
    print("=" * 60)
    
    response = make_request("POST", "/auth/register", TEST_USER_DATA)
    if not response:
        log_test("User Registration", "FAIL", "Network request failed")
        return False
    
    if response.status_code in [200, 201]:
        data = response.json()
        if data.get("token") and data.get("user", {}).get("id"):
            user_id = data["user"]["id"]
            log_test("User Registration", "PASS", f"User registered with ID: {user_id}")
            return True
        else:
            log_test("User Registration", "FAIL", "Missing token or user ID in response")
    elif response.status_code == 400 and "already exists" in response.text:
        # User already exists, try to get user ID by logging in
        log_test("User Registration", "PASS", "User already exists - proceeding with login")
        return True
    else:
        log_test("User Registration", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_user_login():
    """Test 3: User Login"""
    global user_token, user_id
    print("=" * 60)
    print("TEST 3: USER LOGIN")
    print("=" * 60)
    
    login_data = {
        "email": TEST_USER_DATA["email"],
        "password": TEST_USER_DATA["password"]
    }
    
    response = make_request("POST", "/auth/login", login_data)
    if not response:
        log_test("User Login", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if data.get("token"):
            user_token = data["token"]
            # Extract user_id if available
            if data.get("user", {}).get("id"):
                user_id = data["user"]["id"]
            log_test("User Login", "PASS", f"Login successful, token received")
            return True
        else:
            log_test("User Login", "FAIL", "No token in response")
    else:
        log_test("User Login", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_driver_registration():
    """Test 4: Driver Registration"""
    global driver_id
    print("=" * 60)
    print("TEST 4: DRIVER REGISTRATION")
    print("=" * 60)
    
    response = make_request("POST", "/auth/register", TEST_DRIVER_DATA)
    if not response:
        log_test("Driver Registration", "FAIL", "Network request failed")
        return False
    
    if response.status_code in [200, 201]:
        data = response.json()
        if data.get("token") and data.get("user", {}).get("id"):
            driver_id = data["user"]["id"]
            log_test("Driver Registration", "PASS", f"Driver registered with ID: {driver_id}")
            return True
        else:
            log_test("Driver Registration", "FAIL", "Missing token or user ID in response")
    elif response.status_code == 400 and "already exists" in response.text:
        # Driver already exists, try to get driver ID by logging in
        log_test("Driver Registration", "PASS", "Driver already exists - proceeding with login")
        return True
    else:
        log_test("Driver Registration", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_driver_login():
    """Test 5: Driver Login"""
    global driver_token, driver_id
    print("=" * 60)
    print("TEST 5: DRIVER LOGIN")
    print("=" * 60)
    
    login_data = {
        "email": TEST_DRIVER_DATA["email"],
        "password": TEST_DRIVER_DATA["password"]
    }
    
    response = make_request("POST", "/auth/login", login_data)
    if not response:
        log_test("Driver Login", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if data.get("token"):
            driver_token = data["token"]
            # Extract driver_id if available
            if data.get("user", {}).get("id"):
                driver_id = data["user"]["id"]
            verification_status = data.get("user", {}).get("verification_status")
            if verification_status == "pending":
                log_test("Driver Login", "PASS", f"Driver login successful, verification status: {verification_status}")
                return True
            else:
                log_test("Driver Login", "WARN", f"Unexpected verification status: {verification_status}")
                return True
        else:
            log_test("Driver Login", "FAIL", "No token in response")
    else:
        log_test("Driver Login", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_admin_login():
    """Test 6: Admin Login"""
    global admin_token
    print("=" * 60)
    print("TEST 6: ADMIN LOGIN")
    print("=" * 60)
    
    response = make_request("POST", "/auth/admin/login", ADMIN_CREDENTIALS)
    if not response:
        log_test("Admin Login", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if data.get("token"):
            admin_token = data["token"]
            log_test("Admin Login", "PASS", "Admin login successful")
            return True
        else:
            log_test("Admin Login", "FAIL", "No token in response")
    else:
        log_test("Admin Login", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_job_creation():
    """Test 7: Job Creation (with user token)"""
    global job_id
    print("=" * 60)
    print("TEST 7: JOB CREATION")
    print("=" * 60)
    
    if not user_token:
        log_test("Job Creation", "FAIL", "No user token available")
        return False
    
    job_data = {
        "item_type": "furniture_moving",
        "pickup_location": "123 Test Street, Gauteng, South Africa",
        "pickup_lat": -26.2041,
        "pickup_lng": 28.0473,
        "dropoff_location": "456 Destination Road, Gauteng, South Africa", 
        "dropoff_lat": -26.1715,
        "dropoff_lng": 28.0693,
        "vehicle_type": "truck",
        "pickup_date": "2025-01-20",
        "pickup_time": "10:00",
        "additional_info": "Test furniture move - fragile items",
        "is_fragile": True
    }
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("POST", "/jobs", job_data, headers)
    
    if not response:
        log_test("Job Creation", "FAIL", "Network request failed")
        return False
    
    if response.status_code in [200, 201]:
        data = response.json()
        if data.get("id"):
            job_id = data["id"]
            log_test("Job Creation", "PASS", f"Job created with ID: {job_id}")
            return True
        else:
            log_test("Job Creation", "FAIL", "No job ID in response")
    else:
        log_test("Job Creation", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_job_listing():
    """Test 8: Job Listing (user's jobs)"""
    print("=" * 60)
    print("TEST 8: JOB LISTING")
    print("=" * 60)
    
    if not user_token:
        log_test("Job Listing", "FAIL", "No user token available")
        return False
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("GET", "/jobs", headers=headers)
    
    if not response:
        log_test("Job Listing", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, list) and len(data) > 0:
            log_test("Job Listing", "PASS", f"Retrieved {len(data)} jobs")
            return True
        else:
            log_test("Job Listing", "WARN", "No jobs found (empty list)")
            return True
    else:
        log_test("Job Listing", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_job_details():
    """Test 9: Job Details"""
    print("=" * 60)
    print("TEST 9: JOB DETAILS")
    print("=" * 60)
    
    if not user_token or not job_id:
        log_test("Job Details", "FAIL", "Missing user token or job ID")
        return False
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("GET", f"/jobs/{job_id}", headers=headers)
    
    if not response:
        log_test("Job Details", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if data.get("id") == job_id:
            log_test("Job Details", "PASS", f"Job details retrieved for ID: {job_id}")
            return True
        else:
            log_test("Job Details", "FAIL", "Job ID mismatch")
    else:
        log_test("Job Details", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_admin_pending_drivers():
    """Test 10: Admin - List Pending Drivers"""
    print("=" * 60)
    print("TEST 10: ADMIN - PENDING DRIVERS")
    print("=" * 60)
    
    if not admin_token:
        log_test("Admin Pending Drivers", "FAIL", "No admin token available")
        return False
    
    headers = {"Authorization": f"Bearer {admin_token}"}
    response = make_request("GET", "/admin/drivers/pending", headers=headers)
    
    if not response:
        log_test("Admin Pending Drivers", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, list):
            log_test("Admin Pending Drivers", "PASS", f"Retrieved {len(data)} pending drivers")
            return True
        else:
            log_test("Admin Pending Drivers", "FAIL", "Invalid response format")
    else:
        log_test("Admin Pending Drivers", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_driver_approval():
    """Test 11: Admin - Approve Driver"""
    print("=" * 60)
    print("TEST 11: ADMIN - DRIVER APPROVAL")
    print("=" * 60)
    
    if not admin_token or not driver_id:
        log_test("Driver Approval", "FAIL", "Missing admin token or driver ID")
        return False
    
    headers = {"Authorization": f"Bearer {admin_token}"}
    response = make_request("POST", f"/admin/drivers/{driver_id}/approve", headers=headers)
    
    if not response:
        log_test("Driver Approval", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        log_test("Driver Approval", "PASS", f"Driver {driver_id} approved successfully")
        return True
    else:
        log_test("Driver Approval", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_admin_dashboard():
    """Test 12: Admin Dashboard Stats"""
    print("=" * 60)
    print("TEST 12: ADMIN DASHBOARD")
    print("=" * 60)
    
    if not admin_token:
        log_test("Admin Dashboard", "FAIL", "No admin token available")
        return False
    
    headers = {"Authorization": f"Bearer {admin_token}"}
    response = make_request("GET", "/admin/dashboard", headers=headers)
    
    if not response:
        log_test("Admin Dashboard", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if "total_users" in data and "total_drivers" in data:
            log_test("Admin Dashboard", "PASS", f"Dashboard stats: {data}")
            return True
        else:
            log_test("Admin Dashboard", "FAIL", "Missing expected dashboard fields")
    else:
        log_test("Admin Dashboard", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_admin_users():
    """Test 13: Admin - List Users"""
    print("=" * 60)
    print("TEST 13: ADMIN - LIST USERS")
    print("=" * 60)
    
    if not admin_token:
        log_test("Admin List Users", "FAIL", "No admin token available")
        return False
    
    headers = {"Authorization": f"Bearer {admin_token}"}
    response = make_request("GET", "/admin/users", headers=headers)
    
    if not response:
        log_test("Admin List Users", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, list):
            log_test("Admin List Users", "PASS", f"Retrieved {len(data)} users")
            return True
        else:
            log_test("Admin List Users", "FAIL", "Invalid response format")
    else:
        log_test("Admin List Users", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_driver_available_jobs():
    """Test 14: Driver - Available Jobs (after approval)"""
    print("=" * 60)
    print("TEST 14: DRIVER - AVAILABLE JOBS")
    print("=" * 60)
    
    if not driver_token:
        log_test("Driver Available Jobs", "FAIL", "No driver token available")
        return False
    
    headers = {"Authorization": f"Bearer {driver_token}"}
    response = make_request("GET", "/driver/available-jobs", headers=headers)
    
    if not response:
        log_test("Driver Available Jobs", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, list):
            log_test("Driver Available Jobs", "PASS", f"Retrieved {len(data)} available jobs")
            return True
        else:
            log_test("Driver Available Jobs", "FAIL", "Invalid response format")
    else:
        log_test("Driver Available Jobs", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_submit_quote():
    """Test 15: Submit Quote"""
    global quote_id
    print("=" * 60)
    print("TEST 15: SUBMIT QUOTE")
    print("=" * 60)
    
    if not driver_token or not job_id:
        log_test("Submit Quote", "FAIL", "Missing driver token or job ID")
        return False
    
    quote_data = {
        "job_id": job_id,
        "amount": 500.00,
        "currency": "ZAR",
        "message": "Professional moving service with care",
        "estimated_duration": "2-3 hours"
    }
    
    headers = {"Authorization": f"Bearer {driver_token}"}
    response = make_request("POST", "/quotes", quote_data, headers)
    
    if not response:
        log_test("Submit Quote", "FAIL", "Network request failed")
        return False
    
    if response.status_code in [200, 201]:
        data = response.json()
        if data.get("id"):
            quote_id = data["id"]
            log_test("Submit Quote", "PASS", f"Quote submitted with ID: {quote_id}")
            return True
        else:
            log_test("Submit Quote", "FAIL", "No quote ID in response")
    else:
        log_test("Submit Quote", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_accept_quote():
    """Test 16: Accept Quote"""
    print("=" * 60)
    print("TEST 16: ACCEPT QUOTE")
    print("=" * 60)
    
    if not user_token or not quote_id:
        log_test("Accept Quote", "FAIL", "Missing user token or quote ID")
        return False
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("POST", f"/quotes/{quote_id}/accept", headers=headers)
    
    if not response:
        log_test("Accept Quote", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        log_test("Accept Quote", "PASS", f"Quote accepted successfully")
        return True
    else:
        log_test("Accept Quote", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_payment_initialization():
    """Test 17: Payment Initialization"""
    print("=" * 60)
    print("TEST 17: PAYMENT INITIALIZATION")
    print("=" * 60)
    
    if not user_token or not job_id:
        log_test("Payment Initialization", "FAIL", "Missing user token or job ID")
        return False
    
    headers = {"Authorization": f"Bearer {user_token}"}
    params = {"job_id": job_id}
    response = make_request("POST", "/payment/initialize", headers=headers, params=params)
    
    if not response:
        log_test("Payment Initialization", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if data.get("authorization_url"):
            log_test("Payment Initialization", "PASS", f"Payment initialized with URL")
            return True
        else:
            log_test("Payment Initialization", "FAIL", "No authorization URL in response")
    else:
        log_test("Payment Initialization", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_user_wallet():
    """Test 18: User Wallet"""
    print("=" * 60)
    print("TEST 18: USER WALLET")
    print("=" * 60)
    
    if not user_token:
        log_test("User Wallet", "FAIL", "No user token available")
        return False
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("GET", "/user/wallet", headers=headers)
    
    if not response:
        log_test("User Wallet", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if "credits" in data or "available_balance" in data:
            balance_key = "credits" if "credits" in data else "available_balance"
            log_test("User Wallet", "PASS", f"Wallet {balance_key}: {data.get(balance_key, 0)}")
            return True
        else:
            log_test("User Wallet", "FAIL", f"No balance field in response. Got: {list(data.keys()) if isinstance(data, dict) else data}")
    else:
        log_test("User Wallet", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_user_profile():
    """Test 19: User Profile"""
    print("=" * 60)
    print("TEST 19: USER PROFILE")
    print("=" * 60)
    
    if not user_token:
        log_test("User Profile", "FAIL", "No user token available")
        return False
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("GET", "/user/profile", headers=headers)
    
    if not response:
        log_test("User Profile", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if data.get("email") == TEST_USER_DATA["email"]:
            log_test("User Profile", "PASS", f"Profile retrieved for: {data.get('email')}")
            return True
        else:
            log_test("User Profile", "FAIL", "Profile data mismatch")
    else:
        log_test("User Profile", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_user_notifications():
    """Test 20: User Notifications"""
    print("=" * 60)
    print("TEST 20: USER NOTIFICATIONS")
    print("=" * 60)
    
    if not user_token:
        log_test("User Notifications", "FAIL", "No user token available")
        return False
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("GET", "/user/notifications", headers=headers)
    
    if not response:
        log_test("User Notifications", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if "notifications" in data and isinstance(data["notifications"], list):
            log_test("User Notifications", "PASS", f"Retrieved {len(data['notifications'])} notifications")
            return True
        else:
            log_test("User Notifications", "FAIL", f"Invalid response format. Expected 'notifications' key with list. Got: {list(data.keys()) if isinstance(data, dict) else type(data)}")
    else:
        log_test("User Notifications", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_suggestions():
    """Test 21: Submit Suggestion"""
    print("=" * 60)
    print("TEST 21: SUBMIT SUGGESTION")
    print("=" * 60)
    
    if not user_token:
        log_test("Submit Suggestion", "FAIL", "No user token available")
        return False
    
    suggestion_data = {
        "message": "This is a test suggestion from automated testing - please add more vehicle types",
        "suggestion_type": "suggestion"
    }
    
    headers = {"Authorization": f"Bearer {user_token}"}
    response = make_request("POST", "/suggestions", suggestion_data, headers)
    
    if not response:
        log_test("Submit Suggestion", "FAIL", "Network request failed")
        return False
    
    if response.status_code in [200, 201]:
        data = response.json()
        if data.get("id") or data.get("message"):
            suggestion_id = data.get("id", "unknown")
            log_test("Submit Suggestion", "PASS", f"Suggestion submitted successfully")
            return True
        else:
            log_test("Submit Suggestion", "FAIL", f"Unexpected response format: {data}")
    else:
        log_test("Submit Suggestion", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def test_admin_suggestions():
    """Test 22: Admin - View Suggestions"""
    print("=" * 60)
    print("TEST 22: ADMIN - VIEW SUGGESTIONS")
    print("=" * 60)
    
    if not admin_token:
        log_test("Admin View Suggestions", "FAIL", "No admin token available")
        return False
    
    headers = {"Authorization": f"Bearer {admin_token}"}
    response = make_request("GET", "/admin/suggestions", headers=headers)
    
    if not response:
        log_test("Admin View Suggestions", "FAIL", "Network request failed")
        return False
    
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, list):
            log_test("Admin View Suggestions", "PASS", f"Retrieved {len(data)} suggestions")
            return True
        else:
            log_test("Admin View Suggestions", "FAIL", "Invalid response format")
    else:
        log_test("Admin View Suggestions", "FAIL", f"Status: {response.status_code}, Response: {response.text}")
    
    return False

def run_all_tests():
    """Run all tests in sequence"""
    print("🚀 STARTING COMPREHENSIVE BACKEND API TESTING")
    print(f"📡 Base URL: {BASE_URL}")
    print("=" * 80)
    
    tests = [
        test_countries_api,
        test_user_registration,
        test_user_login,
        test_driver_registration,
        test_driver_login,
        test_admin_login,
        test_job_creation,
        test_job_listing,
        test_job_details,
        test_admin_pending_drivers,
        test_driver_approval,
        test_admin_dashboard,
        test_admin_users,
        test_driver_available_jobs,
        test_submit_quote,
        test_accept_quote,
        test_payment_initialization,
        test_user_wallet,
        test_user_profile,
        test_user_notifications,
        test_suggestions,
        test_admin_suggestions
    ]
    
    passed = 0
    failed = 0
    
    for test_func in tests:
        try:
            if test_func():
                passed += 1
            else:
                failed += 1
        except Exception as e:
            log_test(test_func.__name__.replace('test_', '').replace('_', ' ').title(), "FAIL", f"Exception: {str(e)}")
            failed += 1
        
        # Brief pause between tests
        time.sleep(1)
    
    # Final Summary
    print("=" * 80)
    print("🏁 TESTING COMPLETE")
    print("=" * 80)
    print(f"✅ PASSED: {passed}")
    print(f"❌ FAILED: {failed}")
    print(f"📊 SUCCESS RATE: {(passed/(passed+failed)*100):.1f}%")
    
    if failed > 0:
        print("\n⚠️  Some tests failed. Check the logs above for details.")
    else:
        print("\n🎉 All tests passed!")
    
    print("=" * 80)

if __name__ == "__main__":
    run_all_tests()